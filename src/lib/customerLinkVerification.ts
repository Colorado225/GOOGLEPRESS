import type { SupabaseClient } from "@supabase/supabase-js";
import { supabase } from "./supabase";

export type PendingCustomerLink = {
  profileId: string;
  displayName: string | null;
  email: string;
  phoneE164: string | null;
  phoneDisplay: string;
  createdAt: string;
  linkedCustomers: Array<{
    customerId: string;
    customerName: string;
    customerPhone: string;
    matchScore: number;
  }>;
};

export type ActiveCustomerLink = {
  id: string;
  organizationId: string;
  customerId: string;
  userId: string;
  displayName: string | null;
  email: string;
  verifiedPhoneE164: string;
  verifiedAt: string;
  customerName: string;
  customerPhone: string;
};

function normalizePhone(phone: string | null | undefined): string {
  if (!phone) return "";
  return phone.replace(/\D/g, "").replace(/^225/, "");
}

function calculatePhoneMatchScore(
  profilePhone: string | null,
  customerPhone: string | null,
): number {
  const profileDigits = normalizePhone(profilePhone);
  const customerDigits = normalizePhone(customerPhone);
  if (!profileDigits || !customerDigits) return 0;
  if (profileDigits === customerDigits) return 100;
  const profileSet = new Set(profileDigits.split(""));
  const customerSet = new Set(customerDigits.split(""));
  const intersection = [...profileSet].filter((d) => customerSet.has(d)).length;
  const union = new Set([
    ...profileDigits.split(""),
    ...customerDigits.split(""),
  ]).size;
  return Math.round((intersection / union) * 100);
}

export async function listPendingCustomerLinks(): Promise<
  PendingCustomerLink[]
> {
  if (!supabase) return [];

  const { data: profiles, error: profilesError } = await supabase
    .from("profiles")
    .select("user_id, display_name, phone_e164, created_at")
    .order("created_at", { ascending: false });

  if (profilesError) throw new Error(profilesError.message);

  const { data: existingLinks, error: linksError } = await supabase
    .from("customer_account_links")
    .select("user_id")
    .eq("status", "active");

  if (linksError) throw new Error(linksError.message);

  const linkedUserIds = new Set(existingLinks?.map((l) => l.user_id) ?? []);
  const pendingProfiles =
    profiles?.filter((p) => !linkedUserIds.has(p.user_id)) ?? [];

  const { data: customers, error: customersError } = await supabase
    .from("customers")
    .select("id, full_name, phone_display, phone_e164")
    .order("full_name", { ascending: true });

  if (customersError) throw new Error(customersError.message);

  const pendingLinks: PendingCustomerLink[] = [];

  for (const profile of pendingProfiles) {
    const { data: authUser } = await supabase.auth.admin.getUserById(
      profile.user_id,
    );
    const email = authUser?.user?.email ?? "";
    const phoneDisplay = profile.phone_e164
      ? profile.phone_e164.replace("+225", "07 ")
      : "—";

    const matches = (customers ?? [])
      .map((c) => ({
        customerId: c.id,
        customerName: c.full_name,
        customerPhone: c.phone_display ?? c.phone_e164 ?? "",
        matchScore: calculatePhoneMatchScore(profile.phone_e164, c.phone_e164),
      }))
      .filter((m) => m.matchScore >= 70)
      .sort((a, b) => b.matchScore - a.matchScore)
      .slice(0, 5);

    pendingLinks.push({
      profileId: profile.user_id,
      displayName: profile.display_name,
      email,
      phoneE164: profile.phone_e164,
      phoneDisplay,
      createdAt: profile.created_at,
      linkedCustomers: matches,
    });
  }

  return pendingLinks;
}

export async function listActiveCustomerLinks(): Promise<ActiveCustomerLink[]> {
  if (!supabase) return [];

  const { data: links, error: linksError } = await supabase
    .from("customer_account_links")
    .select(
      `
      id,
      organization_id,
      customer_id,
      user_id,
      verified_phone_e164,
      verified_at,
      profiles!inner(display_name),
      customers!inner(full_name, phone_display)
    `,
    )
    .eq("status", "active")
    .order("verified_at", { ascending: false });

  if (linksError) throw new Error(linksError.message);

  return (links ?? []).map((l) => ({
    id: l.id,
    organizationId: l.organization_id,
    customerId: l.customer_id,
    userId: l.user_id,
    displayName: (l.profiles as any)?.display_name,
    email: "",
    verifiedPhoneE164: l.verified_phone_e164,
    verifiedAt: l.verified_at,
    customerName: (l.customers as any)?.full_name,
    customerPhone: (l.customers as any)?.phone_display,
  }));
}

export async function verifyAndLinkCustomer(input: {
  organizationId: string;
  customerId: string;
  userId: string;
  verifiedPhoneE164: string;
}): Promise<void> {
  if (!supabase) throw new Error("Supabase not configured");

  const { error } = await supabase.from("customer_account_links").insert({
    organization_id: input.organizationId,
    customer_id: input.customerId,
    user_id: input.userId,
    verified_phone_e164: input.verifiedPhoneE164,
    status: "active",
  });

  if (error) throw new Error(error.message);
}

export async function revokeCustomerLink(input: {
  linkId: string;
}): Promise<void> {
  if (!supabase) throw new Error("Supabase not configured");

  const { error } = await supabase
    .from("customer_account_links")
    .update({ status: "revoked", revoked_at: new Date().toISOString() })
    .eq("id", input.linkId)
    .eq("status", "active");

  if (error) throw new Error(error.message);
}
