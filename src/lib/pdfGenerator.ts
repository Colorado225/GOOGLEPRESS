import jsPDF from "jspdf";
import type { Customer, LaundryOrder, ShopSettings } from "../types";
import { formatFCFA } from "../data/demoData";
import { encodeCode39 } from "./barcode";
import { getBrandInitials } from "./shopIdentity";
import {
  formatLogisticsSchedule,
  getLogisticsTimeSlotLabel,
  isHomeDeliveryOrder,
  isHomePickupOrder,
} from "./logistics";
import {
  formatPackageCount,
  getOrderStorageLabel,
  hasStructuredStorage,
} from "./storage";
import {
  TICKET_PDF_PAGE_WIDTH_MM,
  TICKET_SHEET_MAX_HEIGHT_MM,
  fitToSheetScale,
} from "./ticketPdfLayout";

/**
 * Génération PDF du ticket en vectoriel (jsPDF), sans capture d'écran.
 *
 * Pourquoi plus de capture : l'ancien pipeline `html2canvas` capturait un
 * clone hors écran — en `opacity: 0`, que html2canvas applique via
 * `globalAlpha`, produisant des PDF blancs/vides ; il était aussi fragile
 * sur mobile (limites canvas) et selon les navigateurs (couleurs oklch).
 * Le rendu vectoriel ci-dessous produit un texte net et sélectionnable,
 * un fichier minuscule, et sa mise en page est déterministe.
 *
 * Garantie « une seule feuille » : la hauteur totale est mesurée avant
 * rendu ; si elle dépasse une feuille A4 utile (275 mm), tout est réduit
 * proportionnellement (`fitToSheetScale`). Le PDF a toujours exactement
 * une page de 80 mm de large. Son contenu suit `ReceiptTicket` (les
 * libellés dérivés ci-dessous doivent rester synchronisés avec lui).
 */

export type TicketPdfVariant = "client" | "atelier";
export type TicketPdfShop = Pick<
  ShopSettings,
  | "name"
  | "tagline"
  | "address"
  | "phone"
  | "logoDataUrl"
  | "city"
  | "email"
  | "openingHours"
  | "ticketHeader"
  | "ticketFooter"
>;

/**
 * Ramène un texte au jeu de caractères des polices standard jsPDF
 * (WinAnsi) : les glyphes décoratifs du ticket écran (★, ✓, ↳…) et les
 * ponctuations typographiques non couvertes sont remplacés ou retirés,
 * jamais émis tels quels (ils deviendraient illisibles dans le PDF).
 */
const PDF_CHAR_REPLACEMENTS: Record<string, string> = {
  "★": "",
  "✓": "",
  "↳": ">",
  "−": "-",
  "–": "-",
  "—": "-",
  "’": "'",
  "‘": "'",
  "“": '"',
  "”": '"',
  "…": "...",
  "œ": "oe",
  "Œ": "OE",
  "€": "EUR",
};

export const toPdfSafeText = (text: string): string =>
  Array.from(text)
    .map((char) => {
      const replacement = PDF_CHAR_REPLACEMENTS[char];
      if (replacement !== undefined) return replacement;
      const code = char.codePointAt(0) ?? 0;
      if (code <= 0xff || char === "•") return char;
      return "";
    })
    .join("");

const PAGE_WIDTH_MM = TICKET_PDF_PAGE_WIDTH_MM;
const MARGIN_X_MM = 4;
const CONTENT_LEFT_MM = MARGIN_X_MM;
const CONTENT_WIDTH_MM = PAGE_WIDTH_MM - MARGIN_X_MM * 2;
const CONTENT_RIGHT_MM = PAGE_WIDTH_MM - MARGIN_X_MM;
const PAD_TOP_MM = 3;
const PAD_BOTTOM_MM = 3;
const PT_TO_MM = 25.4 / 72;

type Rgb = [number, number, number];
const INK: Rgb = [24, 24, 27];
const MUTED: Rgb = [113, 113, 122];
const FAINT: Rgb = [161, 161, 170];
const HAIRLINE: Rgb = [228, 228, 231];
const DARK_BAR: Rgb = [9, 9, 11];
const WHITE: Rgb = [255, 255, 255];

const PAYMENT_LABELS: Record<LaundryOrder["paymentMethod"], string> = {
  especes: "Espèces",
  wave: "Wave",
  momo: "MTN MoMo",
  om: "Orange Money",
};

const STATUS_LABELS: Record<LaundryOrder["status"], string> = {
  received: "Reçu au comptoir",
  washing: "En lavage",
  ironing: "Repassage / finition",
  ready: "Prêt au retrait",
  delivered: "Livré au client",
};

/** Nombre au format français (ex. 4,5 kg) — miroir de ReceiptTicket. */
const formatQty = (value: number): string =>
  value.toLocaleString("fr-FR", { maximumFractionDigits: 2 });

type PdfFont = "helvetica" | "courier";
type PdfFontStyle = "normal" | "bold" | "italic" | "bolditalic";

interface TextOp {
  kind: "text";
  text: string;
  x: number;
  y: number;
  size: number;
  font: PdfFont;
  style: PdfFontStyle;
  align: "left" | "center" | "right";
  color: Rgb;
}
interface RectOp {
  kind: "rect";
  x: number;
  y: number;
  w: number;
  h: number;
  fill?: Rgb;
  stroke?: Rgb;
  strokeWidth?: number;
  radius?: number;
}
interface LineOp {
  kind: "line";
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  width: number;
  color: Rgb;
  dashed?: boolean;
}
interface ImageOp {
  kind: "image";
  dataUrl: string;
  fallbackText: string;
  x: number;
  y: number;
  w: number;
  h: number;
}
type PdfOp = TextOp | RectOp | LineOp | ImageOp;

interface BuiltTicket {
  ops: PdfOp[];
  totalHeightMm: number;
}

interface TextOptions {
  size?: number;
  font?: PdfFont;
  style?: PdfFontStyle;
  color?: Rgb;
  align?: "left" | "center" | "right";
  x?: number;
  width?: number;
  factor?: number;
}

/**
 * Construit la suite d'opérations de dessin à une échelle donnée
 * (1 = taille nominale ; < 1 = réduction « une seule feuille »).
 * Le curseur `y` est la ligne de base du dernier texte émis (mm).
 */
const buildTicketOps = (
  order: LaundryOrder,
  variant: TicketPdfVariant,
  customer: Customer | null | undefined,
  shop: TicketPdfShop,
  scale: number,
): BuiltTicket => {
  const isClient = variant === "client";
  const isSettled = order.remainingBalance <= 0;
  const metrics = new jsPDF({ unit: "mm", format: "a4", orientation: "portrait" });
  const ops: PdfOp[] = [];
  let y = PAD_TOP_MM;

  const gap = (mm: number) => {
    y += mm * scale;
  };
  const setMetrics = (font: PdfFont, style: PdfFontStyle, sizePt: number) => {
    metrics.setFont(font, style);
    metrics.setFontSize(sizePt);
  };
  const textWidth = (text: string, font: PdfFont, style: PdfFontStyle, sizePt: number) => {
    setMetrics(font, style, sizePt);
    return metrics.getTextWidth(toPdfSafeText(text));
  };
  const wrap = (
    text: string,
    font: PdfFont,
    style: PdfFontStyle,
    sizePt: number,
    widthMm: number,
  ): string[] => {
    setMetrics(font, style, sizePt);
    const out: string[] = [];
    for (const paragraph of toPdfSafeText(text).split("\n")) {
      if (paragraph.trim() === "") out.push("");
      else out.push(...metrics.splitTextToSize(paragraph, Math.max(widthMm, 1)));
    }
    return out.length > 0 ? out : [""];
  };

  /** Émet un texte sans retour à la ligne, en avançant le curseur à sa base. */
  const pushText = (text: string, options: TextOptions = {}) => {
    const {
      size = 8.5,
      font = "courier",
      style = "normal",
      color = INK,
      align = "left",
      x = CONTENT_LEFT_MM,
      factor = 1.26,
    } = options;
    y += size * PT_TO_MM * factor * scale;
    ops.push({
      kind: "text",
      text: toPdfSafeText(text),
      x,
      y,
      size: size * scale,
      font,
      style,
      align,
      color,
    });
  };

  /** Émet un bloc de texte éventuellement multiligne. */
  const block = (text: string, options: TextOptions = {}) => {
    const {
      size = 8.5,
      font = "courier",
      style = "normal",
      color = INK,
      align = "left",
      x = CONTENT_LEFT_MM,
      width = CONTENT_WIDTH_MM,
    } = options;
    const lines = wrap(text, font, style, size * scale, width);
    lines.forEach((line, index) => {
      pushText(line, {
        ...options,
        x: align === "center" ? PAGE_WIDTH_MM / 2 : align === "right" ? x + width : x,
      });
      void index;
    });
  };

  /** Ligne libellé (gauche, atténuée) / valeur (droite), valeur repliée si longue. */
  const row = (
    label: string,
    value: string,
    options: { valueBold?: boolean; size?: number } = {},
  ) => {
    const size = options.size ?? 8;
    const advance = size * PT_TO_MM * 1.26 * scale;
    const labelW = textWidth(label, "courier", "normal", size * scale);
    const valueMaxW = Math.max(CONTENT_WIDTH_MM - labelW - 3 * scale, 18 * scale);
    const valueLines = wrap(
      value,
      "courier",
      options.valueBold ? "bold" : "normal",
      size * scale,
      valueMaxW,
    );
    y += advance;
    ops.push({
      kind: "text",
      text: toPdfSafeText(label),
      x: CONTENT_LEFT_MM,
      y,
      size: size * scale,
      font: "courier",
      style: "normal",
      align: "left",
      color: MUTED,
    });
    valueLines.forEach((line, index) => {
      if (index > 0) y += advance;
      ops.push({
        kind: "text",
        text: toPdfSafeText(line),
        x: CONTENT_RIGHT_MM,
        y,
        size: size * scale,
        font: "courier",
        style: options.valueBold ? "bold" : "normal",
        align: "right",
        color: INK,
      });
    });
  };

  const dashedRule = () => {
    gap(1.7);
    ops.push({
      kind: "line",
      x1: CONTENT_LEFT_MM,
      y1: y,
      x2: CONTENT_RIGHT_MM,
      y2: y,
      width: 0.3 * scale,
      color: FAINT,
      dashed: true,
    });
    gap(1.7);
  };

  const doubleRule = () => {
    gap(1.2);
    ops.push({
      kind: "line",
      x1: CONTENT_LEFT_MM,
      y1: y,
      x2: CONTENT_RIGHT_MM,
      y2: y,
      width: 0.55 * scale,
      color: INK,
    });
    const y2 = y + 1.1 * scale;
    ops.push({
      kind: "line",
      x1: CONTENT_LEFT_MM,
      y1: y2,
      x2: CONTENT_RIGHT_MM,
      y2,
      width: 0.3 * scale,
      color: INK,
    });
    y = y2 + 1.2 * scale;
  };

  /* ─── Données dérivées (miroir de ReceiptTicket) ─── */
  let pieces = 0;
  let kilos = 0;
  order.lines.forEach((line) => {
    if (line.pricingType === "kilo") kilos += line.weightKg ?? line.quantity;
    else if (line.unitLabel === "forfait" && line.weightKg !== undefined)
      kilos += line.weightKg;
    else pieces += line.garments ?? line.quantity;
  });
  const itemsSummaryParts: string[] = [];
  if (pieces > 0) itemsSummaryParts.push(`${formatQty(pieces)} pièce${pieces > 1 ? "s" : ""}`);
  if (kilos > 0) itemsSummaryParts.push(`${formatQty(kilos)} kg au poids`);
  const itemsSummary = itemsSummaryParts.join(" + ") || "-";

  const loyaltyPercent =
    customer && customer.loyaltyDiscountPercent > 0
      ? customer.loyaltyDiscountPercent
      : null;
  const isHomePickup = isHomePickupOrder(order);
  const isHomeDelivery = isHomeDeliveryOrder(order);
  const statusLabel =
    order.status === "delivered"
      ? isHomeDelivery
        ? "Livré à domicile"
        : "Remis au comptoir"
      : order.status === "ready"
        ? isHomeDelivery
          ? "Prêt à livrer"
          : "Prêt au retrait"
        : order.status === "received" && isHomePickup
          ? "Collecté à domicile"
          : STATUS_LABELS[order.status];
  const fulfillmentHeadline =
    isHomeDelivery && order.deliveryDate
      ? formatLogisticsSchedule(order.deliveryDate, order.deliveryTimeSlot)
      : order.promisedAt;

  /* ─── En-tête boutique ─── */
  const initials = getBrandInitials(shop.name || "Mon pressing");
  if (shop.logoDataUrl) {
    const logoSize = 11 * scale;
    ops.push({
      kind: "image",
      dataUrl: shop.logoDataUrl,
      fallbackText: initials,
      x: (PAGE_WIDTH_MM - logoSize) / 2,
      y,
      w: logoSize,
      h: logoSize,
    });
    y += logoSize + 1.4 * scale;
  } else {
    const box = 9 * scale;
    const boxX = (PAGE_WIDTH_MM - box) / 2;
    ops.push({
      kind: "rect",
      x: boxX,
      y,
      w: box,
      h: box,
      fill: DARK_BAR,
      radius: 1.2 * scale,
    });
    ops.push({
      kind: "text",
      text: toPdfSafeText(initials),
      x: PAGE_WIDTH_MM / 2,
      y: y + box * 0.68,
      size: 11 * scale,
      font: "helvetica",
      style: "bold",
      align: "center",
      color: WHITE,
    });
    y += box + 1.4 * scale;
  }
  block((shop.name || "Mon pressing").toUpperCase(), {
    size: 13,
    font: "helvetica",
    style: "bold",
    align: "center",
  });
  if (shop.tagline) {
    gap(0.6);
    block(shop.tagline, { size: 7, color: MUTED, align: "center" });
  }
  if (shop.ticketHeader) {
    block(shop.ticketHeader, { size: 6.5, color: MUTED, align: "center" });
  }
  const fullAddress = [shop.address, shop.city].filter(Boolean).join(", ");
  if (fullAddress) block(fullAddress, { size: 7, color: MUTED, align: "center" });
  if (shop.phone) block(`Tél: ${shop.phone}`, { size: 7, color: MUTED, align: "center" });
  if (shop.email) block(shop.email, { size: 6.5, color: MUTED, align: "center" });
  if (shop.openingHours) block(shop.openingHours, { size: 6.5, color: MUTED, align: "center" });

  gap(2.2);
  doubleRule();

  /* ─── Type de document + numéro ─── */
  const badge = `${order.serviceCategory === "blanchisserie" ? "BLANCHISSERIE" : "PRESSING"}${
    order.serviceFees > 0 ? " • EXPRESS" : ""
  }${isHomePickup || isHomeDelivery ? " • DOMICILE" : ""}${order.isUrgent ? " • URGENT" : ""}`;
  y += 9.5 * PT_TO_MM * 1.26 * scale;
  ops.push({
    kind: "text",
    text: isClient ? "REÇU CLIENT" : "FICHE ATELIER",
    x: CONTENT_LEFT_MM,
    y,
    size: 9.5 * scale,
    font: "helvetica",
    style: "bold",
    align: "left",
    color: INK,
  });
  ops.push({
    kind: "text",
    text: toPdfSafeText(badge),
    x: CONTENT_RIGHT_MM,
    y,
    size: 7 * scale,
    font: "courier",
    style: "bold",
    align: "right",
    color: INK,
  });

  gap(2);
  block(order.ticketNumber, {
    size: 19,
    font: "helvetica",
    style: "bold",
    align: "center",
    factor: 1.15,
  });

  dashedRule();

  /* ─── Dates & statut ─── */
  row(isHomePickup ? "Compté le" : "Déposé le", order.receivedAt);
  row("Statut", statusLabel, { valueBold: true });
  if (order.readyAt) row("Prêt le", order.readyAt);
  if (order.deliveredAt)
    row(isHomeDelivery ? "Livré le" : "Remis le", order.deliveredAt);
  const storageLabel = getOrderStorageLabel(order);
  if (storageLabel) row("Emplacement", storageLabel as string);

  /* ─── Retrait / livraison prévue ─── */
  gap(2.2);
  {
    const boxTop = y;
    const insertAt = ops.length;
    block(isHomeDelivery ? "LIVRAISON PRÉVUE" : "RETRAIT PRÉVU", {
      size: 7,
      style: "bold",
      color: MUTED,
      align: "center",
    });
    block(fulfillmentHeadline, {
      size: 12.5,
      font: "helvetica",
      style: "bold",
      align: "center",
      width: CONTENT_WIDTH_MM - 6,
      x: CONTENT_LEFT_MM + 3,
    });
    if (isHomeDelivery) {
      block(`Prêt promis: ${order.promisedAt}`, {
        size: 7.5,
        color: MUTED,
        align: "center",
      });
    }
    const boxBottom = y + 2.2 * scale;
    ops.splice(insertAt, 0, {
      kind: "rect",
      x: CONTENT_LEFT_MM,
      y: boxTop,
      w: CONTENT_WIDTH_MM,
      h: boxBottom - boxTop,
      stroke: INK,
      strokeWidth: 0.55 * scale,
    });
    y = boxBottom;
  }

  /* ─── Client ─── */
  dashedRule();
  block("CLIENT", { size: 7, style: "bold", color: MUTED });
  block(
    `${order.customerName}${customer?.isVip ? " - VIP" : ""}`,
    { size: 9.5, style: "bold" },
  );
  if (order.customerPhone) block(order.customerPhone, { size: 8.5 });
  if (order.customerAddress)
    block(order.customerAddress, { size: 7.5, color: MUTED });

  /* ─── Logistique ─── */
  dashedRule();
  block("LOGISTIQUE", { size: 7, style: "bold", color: MUTED });
  row("Origine", isHomePickup ? "Ramassage à domicile" : "Dépôt au comptoir");
  row("Remise", isHomeDelivery ? "Livraison à domicile" : "Retrait au comptoir");
  if (isHomePickup && order.collectionDate) {
    row(
      "Collecte",
      formatLogisticsSchedule(order.collectionDate, order.collectionTimeSlot),
    );
  }
  if (isHomePickup && order.collectionAddress) {
    block(
      `Adresse de collecte : ${order.collectionAddress}${
        order.collectionAddressDetails ? ` - ${order.collectionAddressDetails}` : ""
      }`,
      { size: 7.5, color: MUTED },
    );
  }
  if (isHomeDelivery && order.deliveryAddress) {
    block(
      `Adresse de livraison : ${order.deliveryAddress}${
        order.deliveryAddressDetails ? ` - ${order.deliveryAddressDetails}` : ""
      }`,
      { size: 7.5, color: MUTED },
    );
  }
  if (isHomeDelivery && order.deliveryTimeSlot) {
    row("Créneau", getLogisticsTimeSlotLabel(order.deliveryTimeSlot));
  }

  /* ─── Articles ─── */
  dashedRule();
  {
    y += 7 * PT_TO_MM * 1.26 * scale;
    ops.push({
      kind: "text",
      text: "ARTICLES CONFIÉS",
      x: CONTENT_LEFT_MM,
      y,
      size: 7 * scale,
      font: "courier",
      style: "bold",
      align: "left",
      color: MUTED,
    });
    if (isClient) {
      ops.push({
        kind: "text",
        text: "MONTANT",
        x: CONTENT_RIGHT_MM,
        y,
        size: 7 * scale,
        font: "courier",
        style: "bold",
        align: "right",
        color: MUTED,
      });
    }
  }
  gap(1);

  order.lines.forEach((line, index) => {
    if (index > 0) {
      gap(0.7);
      ops.push({
        kind: "line",
        x1: CONTENT_LEFT_MM,
        y1: y,
        x2: CONTENT_RIGHT_MM,
        y2: y,
        width: 0.22 * scale,
        color: HAIRLINE,
      });
      gap(0.9);
    }
    const isKilo = line.pricingType === "kilo";
    const isPackage = line.unitLabel === "forfait";
    const qtyLabel = isKilo
      ? `${formatQty(line.weightKg ?? line.quantity)} kg`
      : isPackage
        ? `${formatQty(line.quantity)} forfait${line.quantity > 1 ? "s" : ""}`
        : `${formatQty(line.quantity)} ×`;
    const priceDetail = isKilo
      ? `à ${formatFCFA(line.unitPrice)}/kg`
      : isPackage
        ? `${formatFCFA(line.unitPrice)} / forfait`
        : line.quantity > 1
          ? `${formatQty(line.quantity)} × ${formatFCFA(line.unitPrice)}`
          : formatFCFA(line.unitPrice);

    const nameText = `${qtyLabel} ${line.name}`;
    if (isClient) {
      const amountText = formatFCFA(line.subtotal);
      const amountW = textWidth(amountText, "courier", "bold", 8.5 * scale);
      const nameLines = wrap(
        nameText,
        "courier",
        "bold",
        8.5 * scale,
        Math.max(CONTENT_WIDTH_MM - amountW - 3 * scale, 20 * scale),
      );
      nameLines.forEach((nameLine, nameIdx) => {
        const advance = 8.5 * PT_TO_MM * 1.26 * scale;
        y += advance;
        ops.push({
          kind: "text",
          text: toPdfSafeText(nameLine),
          x: CONTENT_LEFT_MM,
          y,
          size: 8.5 * scale,
          font: "courier",
          style: "bold",
          align: "left",
          color: INK,
        });
        if (nameIdx === 0) {
          ops.push({
            kind: "text",
            text: toPdfSafeText(amountText),
            x: CONTENT_RIGHT_MM,
            y,
            size: 8.5 * scale,
            font: "courier",
            style: "bold",
            align: "right",
            color: INK,
          });
        }
      });
    } else {
      block(nameText, { size: 8.5, style: "bold" });
    }

    const detailParts: string[] = [line.serviceType];
    if (order.serviceCategory === "pressing") {
      detailParts.push((line.isExpress ?? order.isUrgent) ? "Express 24h" : "Normal");
    }
    if (isClient) detailParts.push(priceDetail);
    if (isPackage && line.weightKg !== undefined) {
      detailParts.push(`Poids couvert: ${formatQty(line.weightKg)} kg`);
    }
    if (line.color) detailParts.push(`Couleur: ${line.color}`);
    if (line.finishes && line.finishes.length > 0) {
      detailParts.push(line.finishes.map((finish) => finish.label).join(", "));
    }
    block(detailParts.join(" • "), { size: 7.5, color: MUTED });

    if (line.notes) {
      block(`> ${line.notes}`, { size: 7.5, style: "italic", color: MUTED });
    }
    gap(0.8);
  });

  block(`Total articles : ${itemsSummary}`, { size: 7.5, color: MUTED });

  /* ─── Totaux & paiement (exemplaire client) ─── */
  if (isClient) {
    dashedRule();
    row("Sous-total", formatFCFA(order.subtotal));
    if (order.serviceFees > 0) {
      row("Supplément express", `+${formatFCFA(order.serviceFees)}`);
    }
    if (isHomePickup) {
      row(
        "Ramassage à domicile",
        (order.collectionFee ?? 0) > 0 ? `+${formatFCFA(order.collectionFee ?? 0)}` : "Offert",
      );
    }
    if (isHomeDelivery) {
      row(
        "Livraison à domicile",
        (order.deliveryFee ?? 0) > 0 ? `+${formatFCFA(order.deliveryFee ?? 0)}` : "Offerte",
      );
    }
    if (order.discount > 0) {
      row(
        loyaltyPercent ? `Remise fidélité (-${loyaltyPercent} %)` : "Remise fidélité",
        `-${formatFCFA(order.discount)}`,
      );
    }

    gap(1.6);
    ops.push({
      kind: "line",
      x1: CONTENT_LEFT_MM,
      y1: y,
      x2: CONTENT_RIGHT_MM,
      y2: y,
      width: 0.55 * scale,
      color: INK,
    });
    y += 15 * PT_TO_MM * 1.3 * scale;
    ops.push({
      kind: "text",
      text: "TOTAL",
      x: CONTENT_LEFT_MM,
      y,
      size: 11 * scale,
      font: "helvetica",
      style: "bold",
      align: "left",
      color: INK,
    });
    ops.push({
      kind: "text",
      text: toPdfSafeText(formatFCFA(order.total)),
      x: CONTENT_RIGHT_MM,
      y,
      size: 15 * scale,
      font: "helvetica",
      style: "bold",
      align: "right",
      color: INK,
    });
    ops.push({
      kind: "line",
      x1: CONTENT_LEFT_MM,
      y1: y + 1.4 * scale,
      x2: CONTENT_RIGHT_MM,
      y2: y + 1.4 * scale,
      width: 0.55 * scale,
      color: INK,
    });
    y += 3.2 * scale;

    row(`Acompte reçu (${PAYMENT_LABELS[order.paymentMethod]})`, formatFCFA(order.depositPaid), {
      valueBold: true,
    });

    if (isSettled) {
      gap(2.4);
      const stampText = "SOLDÉ - PAYÉ";
      const stampSize = 10 * scale;
      const stampW =
        textWidth(stampText, "helvetica", "bold", stampSize) + 9 * scale;
      const stampH = 7.5 * scale;
      const stampX = (PAGE_WIDTH_MM - stampW) / 2;
      const stampTop = y;
      ops.push({
        kind: "rect",
        x: stampX,
        y: stampTop,
        w: stampW,
        h: stampH,
        stroke: INK,
        strokeWidth: 0.6 * scale,
        radius: 0.8 * scale,
      });
      ops.push({
        kind: "text",
        text: stampText,
        x: PAGE_WIDTH_MM / 2,
        y: stampTop + stampH * 0.68,
        size: stampSize,
        font: "helvetica",
        style: "bold",
        align: "center",
        color: INK,
      });
      y = stampTop + stampH;
    } else {
      gap(2);
      const barH = 8.5 * scale;
      const barTop = y;
      ops.push({
        kind: "rect",
        x: CONTENT_LEFT_MM,
        y: barTop,
        w: CONTENT_WIDTH_MM,
        h: barH,
        fill: DARK_BAR,
      });
      const baseline = barTop + barH * 0.66;
      ops.push({
        kind: "text",
        text: "RESTE À PAYER",
        x: CONTENT_LEFT_MM + 2.5 * scale,
        y: baseline,
        size: 8 * scale,
        font: "helvetica",
        style: "bold",
        align: "left",
        color: WHITE,
      });
      ops.push({
        kind: "text",
        text: toPdfSafeText(formatFCFA(order.remainingBalance)),
        x: CONTENT_RIGHT_MM - 2.5 * scale,
        y: baseline,
        size: 12.5 * scale,
        font: "helvetica",
        style: "bold",
        align: "right",
        color: WHITE,
      });
      y = barTop + barH;
      gap(1.2);
      block(
        isHomeDelivery
          ? "à régler au coursier lors de la livraison"
          : "à régler au retrait du linge",
        { size: 7, color: MUTED, align: "center" },
      );
    }
  }

  /* ─── Informations de production (fiche atelier) ─── */
  if (!isClient) {
    dashedRule();
    block("PRODUCTION", { size: 7, style: "bold", color: MUTED });
    row("Machine", order.machineAssigned ?? "Non renseignée");
    row("Responsable", order.assignee ?? "Non assigné");
    row("Emplacement", getOrderStorageLabel(order) ?? "Non renseigné");
    if (hasStructuredStorage(order)) row("Paquets", formatPackageCount(order));
    if (order.storedAt) row("Rangée le", order.storedAt);
    if (order.storageNotes) row("Repère", order.storageNotes);
    if (typeof order.progressPercent === "number") {
      gap(0.8);
      row("Avancement", `${order.progressPercent} %`, { valueBold: true });
      const barH = 2 * scale;
      const barTop = y + 1 * scale;
      ops.push({
        kind: "rect",
        x: CONTENT_LEFT_MM,
        y: barTop,
        w: CONTENT_WIDTH_MM,
        h: barH,
        fill: HAIRLINE,
      });
      const pct = Math.min(100, Math.max(0, order.progressPercent)) / 100;
      if (pct > 0) {
        ops.push({
          kind: "rect",
          x: CONTENT_LEFT_MM,
          y: barTop,
          w: CONTENT_WIDTH_MM * pct,
          h: barH,
          fill: INK,
        });
      }
      y = barTop + barH;
    }
  }

  /* ─── Consignes ─── */
  if (order.notes) {
    dashedRule();
    if (isClient) {
      block("CONSIGNES", { size: 7, style: "bold", color: MUTED });
      block(order.notes, { size: 8 });
    } else {
      gap(1.4);
      const boxTop = y;
      const insertAt = ops.length;
      gap(0.9);
      block("CONSIGNES", {
        size: 7,
        style: "bold",
        color: MUTED,
        x: CONTENT_LEFT_MM + 2.5 * scale,
      });
      block(order.notes, { size: 8, width: CONTENT_WIDTH_MM - 5 * scale, x: CONTENT_LEFT_MM + 2.5 * scale });
      const boxBottom = y + 2 * scale;
      ops.splice(insertAt, 0, {
        kind: "rect",
        x: CONTENT_LEFT_MM,
        y: boxTop,
        w: CONTENT_WIDTH_MM,
        h: boxBottom - boxTop,
        stroke: INK,
        strokeWidth: 0.55 * scale,
      });
      y = boxBottom;
    }
  }

  /* ─── Pied de ticket ─── */
  doubleRule();
  if (isClient) {
    block(
      `- ${
        isHomeDelivery
          ? "Présentez ce reçu au coursier lors de la livraison."
          : "Retrait uniquement contre présentation de ce reçu."
      }`,
      { size: 7, color: MUTED },
    );
    block(
      `- Merci de vérifier vos articles ${
        isHomeDelivery ? "avec le coursier lors de la remise" : "au comptoir lors du retrait"
      }.`,
      { size: 7, color: MUTED },
    );
    block(
      `- Articles non réclamés 30 jours après la date de ${
        isHomeDelivery ? "livraison" : "retrait"
      } prévue : l'établissement ne pourra être tenu responsable de leur conservation.`,
      { size: 7, color: MUTED },
    );
    if (shop.ticketFooter) {
      gap(0.8);
      block(shop.ticketFooter, { size: 7, color: MUTED, align: "center" });
    }
  } else {
    block("Fiche à joindre au linge pendant tout le traitement. Ne pas remettre au client.", {
      size: 7,
      color: MUTED,
    });
  }

  gap(1.6);
  block(isClient ? "Merci de votre confiance !" : "Bon traitement !", {
    size: 10,
    font: "helvetica",
    style: "bold",
    align: "center",
  });

  /* ─── Code-barres ─── */
  const barcode = encodeCode39(order.ticketNumber);
  if (barcode.encodedText) {
    gap(2);
    const targetW = Math.min(54 * scale, CONTENT_WIDTH_MM);
    const unit = targetW / barcode.totalWidth;
    const barH = 9 * scale;
    const startX = CONTENT_LEFT_MM + (CONTENT_WIDTH_MM - targetW) / 2;
    const barTop = y;
    for (const bar of barcode.bars) {
      ops.push({
        kind: "rect",
        x: startX + bar.x * unit,
        y: barTop,
        w: Math.max(bar.width * unit, 0.12 * scale),
        h: barH,
        fill: INK,
      });
    }
    y = barTop + barH;
    gap(1.2);
    block(order.ticketNumber.replace("#", ""), { size: 8, align: "center" });
  }
  block(
    isClient
      ? isHomeDelivery
        ? "Exemplaire client - à conserver pour la livraison"
        : "Exemplaire client - à conserver pour le retrait"
      : "Exemplaire atelier - usage interne",
    { size: 6.5, color: MUTED, align: "center" },
  );

  return { ops, totalHeightMm: y + PAD_BOTTOM_MM };
};

const drawOps = (doc: jsPDF, ops: PdfOp[]) => {
  for (const op of ops) {
    if (op.kind === "text") {
      doc.setFont(op.font, op.style);
      doc.setFontSize(op.size);
      doc.setTextColor(op.color[0], op.color[1], op.color[2]);
      doc.text(op.text, op.x, op.y, { align: op.align });
    } else if (op.kind === "rect") {
      if (op.fill) doc.setFillColor(op.fill[0], op.fill[1], op.fill[2]);
      if (op.stroke) {
        doc.setDrawColor(op.stroke[0], op.stroke[1], op.stroke[2]);
        doc.setLineWidth(op.strokeWidth ?? 0.4);
      }
      const style = op.fill && op.stroke ? "FD" : op.fill ? "F" : "S";
      if (op.radius) doc.roundedRect(op.x, op.y, op.w, op.h, op.radius, op.radius, style);
      else doc.rect(op.x, op.y, op.w, op.h, style);
    } else if (op.kind === "line") {
      doc.setDrawColor(op.color[0], op.color[1], op.color[2]);
      doc.setLineWidth(op.width);
      if (op.dashed) doc.setLineDashPattern([1.5, 1.1], 0);
      doc.line(op.x1, op.y1, op.x2, op.y2);
      if (op.dashed) doc.setLineDashPattern([], 0);
    } else {
      // Logo de la boutique : PNG/JPEG acceptés ; tout autre format
      // (WebP…) retombe sur le monogramme, jamais en erreur fatale.
      let placed = false;
      for (const format of ["PNG", "JPEG"] as const) {
        try {
          doc.addImage(op.dataUrl, format, op.x, op.y, op.w, op.h);
          placed = true;
          break;
        } catch {
          // format non pris en charge : on essaie le suivant
        }
      }
      if (!placed) {
        doc.setFillColor(DARK_BAR[0], DARK_BAR[1], DARK_BAR[2]);
        doc.roundedRect(op.x, op.y, op.w, op.h, op.w * 0.12, op.w * 0.12, "F");
        doc.setFont("helvetica", "bold");
        doc.setFontSize(op.w * 0.36);
        doc.setTextColor(WHITE[0], WHITE[1], WHITE[2]);
        doc.text(op.fallbackText, op.x + op.w / 2, op.y + op.h * 0.66, {
          align: "center",
        });
      }
    }
  }
};

/**
 * Génère le PDF du ticket (reçu client ou fiche atelier) en vectoriel.
 * Le document tient toujours sur une seule page de 80 mm de large,
 * quelle que soit la longueur de la commande.
 */
export const generateTicketPDF = async (
  order: LaundryOrder,
  variant: TicketPdfVariant,
  customer: Customer | null | undefined,
  shop: TicketPdfShop,
): Promise<Blob> => {
  let scale = 1;
  let built = buildTicketOps(order, variant, customer, shop, scale);
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const factor = fitToSheetScale(built.totalHeightMm, TICKET_SHEET_MAX_HEIGHT_MM);
    if (factor >= 1) break;
    scale *= factor;
    built = buildTicketOps(order, variant, customer, shop, scale);
  }

  const pageHeightMm = Math.max(built.totalHeightMm, 20);
  const doc = new jsPDF({
    orientation: pageHeightMm >= PAGE_WIDTH_MM ? "portrait" : "landscape",
    unit: "mm",
    format: [PAGE_WIDTH_MM, pageHeightMm],
  });
  doc.setProperties({
    title: `Ticket ${order.ticketNumber} - ${
      variant === "atelier" ? "fiche atelier" : "reçu client"
    }`,
  });
  drawOps(doc, built.ops);
  return doc.output("blob");
};

export function downloadPDF(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  // Révocation différée : révoquer aussitôt peut annuler le téléchargement
  // sur certains navigateurs.
  window.setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export function shareViaWhatsApp(
  phone: string,
  ticketNumber: string,
  shopName: string,
  message?: string,
): void {
  // Même normalisation que les rappels « commande prête » : un numéro
  // ivoirien local à 10 chiffres (07…) devient international (22507…),
  // sinon wa.me rejette le lien.
  const digits = phone.replace(/\D/g, "");
  const cleanPhone = digits.length === 10 ? `225${digits}` : digits;
  const defaultMessage = `Bonjour ! Voici votre ticket n°${ticketNumber} de ${shopName}. Merci pour votre confiance !`;
  const finalMessage = encodeURIComponent(message || defaultMessage);
  window.open(`https://wa.me/${cleanPhone}?text=${finalMessage}`, "_blank");
}

export async function sharePDF(blob: Blob, filename: string): Promise<boolean> {
  const file = new File([blob], filename, { type: "application/pdf" });
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try {
      await navigator.share({
        title: filename,
        files: [file],
      });
      return true;
    } catch {
      return false;
    }
  }
  return false;
}
