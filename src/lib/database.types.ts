// Généré par scripts/generate-supabase-types.mjs.
// Source : application locale PGlite des migrations supabase/migrations/*.sql.
// Ne pas modifier manuellement ; régénérer après toute nouvelle migration.

export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[];

export type Database = {
  public: {
    Tables: {
      "attendance_records": {
        Row: {
          "id": string;
          "organization_id": string;
          "shop_id": string;
          "employee_id": string;
          "business_date": string;
          "status": string;
          "arrival_time": string | null;
          "reason": string | null;
          "notes": string | null;
          "recorded_by": string | null;
          "created_at": string;
          "updated_at": string;
        };
        Insert: {
          "id"?: string;
          "organization_id": string;
          "shop_id": string;
          "employee_id": string;
          "business_date": string;
          "status": string;
          "arrival_time"?: string | null;
          "reason"?: string | null;
          "notes"?: string | null;
          "recorded_by"?: string | null;
          "created_at"?: string;
          "updated_at"?: string;
        };
        Update: {
          "id"?: string;
          "organization_id"?: string;
          "shop_id"?: string;
          "employee_id"?: string;
          "business_date"?: string;
          "status"?: string;
          "arrival_time"?: string | null;
          "reason"?: string | null;
          "notes"?: string | null;
          "recorded_by"?: string | null;
          "created_at"?: string;
          "updated_at"?: string;
        };
        Relationships: [
          {
            foreignKeyName: "attendance_records_organization_id_shop_id_employee_id_fkey";
            columns: ["organization_id","shop_id","employee_id"];
            isOneToOne: false;
            referencedRelation: "employees";
            referencedColumns: ["organization_id","shop_id","id"];
          },
          {
            foreignKeyName: "attendance_records_recorded_by_fkey";
            columns: ["recorded_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["user_id"];
          }
        ];
      };
      "audit_log": {
        Row: {
          "id": string;
          "organization_id": string | null;
          "shop_id": string | null;
          "actor_user_id": string | null;
          "actor_type": string;
          "action": string;
          "resource_type": string | null;
          "resource_id": string | null;
          "metadata": Json;
          "created_at": string;
        };
        Insert: {
          "id"?: string;
          "organization_id"?: string | null;
          "shop_id"?: string | null;
          "actor_user_id"?: string | null;
          "actor_type": string;
          "action": string;
          "resource_type"?: string | null;
          "resource_id"?: string | null;
          "metadata"?: Json;
          "created_at"?: string;
        };
        Update: {
          "id"?: string;
          "organization_id"?: string | null;
          "shop_id"?: string | null;
          "actor_user_id"?: string | null;
          "actor_type"?: string;
          "action"?: string;
          "resource_type"?: string | null;
          "resource_id"?: string | null;
          "metadata"?: Json;
          "created_at"?: string;
        };
        Relationships: [
          {
            foreignKeyName: "audit_log_actor_user_id_fkey";
            columns: ["actor_user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "audit_log_organization_id_shop_id_fkey";
            columns: ["organization_id","shop_id"];
            isOneToOne: false;
            referencedRelation: "shops";
            referencedColumns: ["organization_id","id"];
          }
        ];
      };
      "cash_register_days": {
        Row: {
          "id": string;
          "organization_id": string;
          "shop_id": string;
          "business_date": string;
          "cash_amount_xof": number;
          "wave_amount_xof": number;
          "mobile_money_amount_xof": number;
          "total_amount_xof": number | null;
          "float_amount_xof": number;
          "monthly_target_xof": number;
          "month_achieved_xof": number;
          "status": string;
          "closed_at": string | null;
          "closed_by": string | null;
          "created_at": string;
          "updated_at": string;
        };
        Insert: {
          "id"?: string;
          "organization_id": string;
          "shop_id": string;
          "business_date": string;
          "cash_amount_xof"?: number;
          "wave_amount_xof"?: number;
          "mobile_money_amount_xof"?: number;
          "total_amount_xof"?: number | null;
          "float_amount_xof"?: number;
          "monthly_target_xof"?: number;
          "month_achieved_xof"?: number;
          "status"?: string;
          "closed_at"?: string | null;
          "closed_by"?: string | null;
          "created_at"?: string;
          "updated_at"?: string;
        };
        Update: {
          "id"?: string;
          "organization_id"?: string;
          "shop_id"?: string;
          "business_date"?: string;
          "cash_amount_xof"?: number;
          "wave_amount_xof"?: number;
          "mobile_money_amount_xof"?: number;
          "total_amount_xof"?: number | null;
          "float_amount_xof"?: number;
          "monthly_target_xof"?: number;
          "month_achieved_xof"?: number;
          "status"?: string;
          "closed_at"?: string | null;
          "closed_by"?: string | null;
          "created_at"?: string;
          "updated_at"?: string;
        };
        Relationships: [
          {
            foreignKeyName: "cash_register_days_closed_by_fkey";
            columns: ["closed_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "cash_register_days_organization_id_shop_id_fkey";
            columns: ["organization_id","shop_id"];
            isOneToOne: false;
            referencedRelation: "shops";
            referencedColumns: ["organization_id","id"];
          }
        ];
      };
      "communication_preferences": {
        Row: {
          "id": string;
          "organization_id": string;
          "customer_id": string;
          "user_id": string | null;
          "transactional_in_app": boolean;
          "transactional_push": boolean;
          "transactional_whatsapp": boolean;
          "transactional_whatsapp_consented_at": string | null;
          "transactional_sms": boolean;
          "transactional_sms_consented_at": string | null;
          "transactional_email": boolean;
          "marketing_opt_in": boolean;
          "marketing_consented_at": string | null;
          "consent_source": string | null;
          "created_at": string;
          "updated_at": string;
        };
        Insert: {
          "id"?: string;
          "organization_id": string;
          "customer_id": string;
          "user_id"?: string | null;
          "transactional_in_app"?: boolean;
          "transactional_push"?: boolean;
          "transactional_whatsapp"?: boolean;
          "transactional_whatsapp_consented_at"?: string | null;
          "transactional_sms"?: boolean;
          "transactional_sms_consented_at"?: string | null;
          "transactional_email"?: boolean;
          "marketing_opt_in"?: boolean;
          "marketing_consented_at"?: string | null;
          "consent_source"?: string | null;
          "created_at"?: string;
          "updated_at"?: string;
        };
        Update: {
          "id"?: string;
          "organization_id"?: string;
          "customer_id"?: string;
          "user_id"?: string | null;
          "transactional_in_app"?: boolean;
          "transactional_push"?: boolean;
          "transactional_whatsapp"?: boolean;
          "transactional_whatsapp_consented_at"?: string | null;
          "transactional_sms"?: boolean;
          "transactional_sms_consented_at"?: string | null;
          "transactional_email"?: boolean;
          "marketing_opt_in"?: boolean;
          "marketing_consented_at"?: string | null;
          "consent_source"?: string | null;
          "created_at"?: string;
          "updated_at"?: string;
        };
        Relationships: [
          {
            foreignKeyName: "communication_preferences_organization_id_customer_id_fkey";
            columns: ["organization_id","customer_id"];
            isOneToOne: false;
            referencedRelation: "customers";
            referencedColumns: ["organization_id","id"];
          },
          {
            foreignKeyName: "communication_preferences_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["user_id"];
          }
        ];
      };
      "conversation_internal_notes": {
        Row: {
          "id": string;
          "organization_id": string;
          "shop_id": string;
          "customer_id": string;
          "conversation_id": string;
          "author_user_id": string;
          "body": string;
          "created_at": string;
          "updated_at": string;
        };
        Insert: {
          "id"?: string;
          "organization_id": string;
          "shop_id": string;
          "customer_id": string;
          "conversation_id": string;
          "author_user_id": string;
          "body": string;
          "created_at"?: string;
          "updated_at"?: string;
        };
        Update: {
          "id"?: string;
          "organization_id"?: string;
          "shop_id"?: string;
          "customer_id"?: string;
          "conversation_id"?: string;
          "author_user_id"?: string;
          "body"?: string;
          "created_at"?: string;
          "updated_at"?: string;
        };
        Relationships: [
          {
            foreignKeyName: "conversation_internal_notes_author_user_id_fkey";
            columns: ["author_user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "conversation_internal_notes_organization_id_shop_id_custom_fkey";
            columns: ["organization_id","shop_id","customer_id","conversation_id"];
            isOneToOne: false;
            referencedRelation: "conversations";
            referencedColumns: ["organization_id","shop_id","customer_id","id"];
          }
        ];
      };
      "conversation_reads": {
        Row: {
          "conversation_id": string;
          "user_id": string;
          "last_read_message_id": string | null;
          "last_read_at": string | null;
          "updated_at": string;
        };
        Insert: {
          "conversation_id": string;
          "user_id": string;
          "last_read_message_id"?: string | null;
          "last_read_at"?: string | null;
          "updated_at"?: string;
        };
        Update: {
          "conversation_id"?: string;
          "user_id"?: string;
          "last_read_message_id"?: string | null;
          "last_read_at"?: string | null;
          "updated_at"?: string;
        };
        Relationships: [
          {
            foreignKeyName: "conversation_reads_conversation_id_fkey";
            columns: ["conversation_id"];
            isOneToOne: false;
            referencedRelation: "conversations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "conversation_reads_conversation_id_last_read_message_id_fkey";
            columns: ["conversation_id","last_read_message_id"];
            isOneToOne: false;
            referencedRelation: "messages";
            referencedColumns: ["conversation_id","id"];
          },
          {
            foreignKeyName: "conversation_reads_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["user_id"];
          }
        ];
      };
      "conversations": {
        Row: {
          "id": string;
          "organization_id": string;
          "shop_id": string;
          "customer_id": string;
          "order_id": string | null;
          "logistics_task_id": string | null;
          "conversation_type": string;
          "status": string;
          "assigned_to": string | null;
          "last_message_id": string | null;
          "last_message_at": string | null;
          "last_message_preview": string | null;
          "created_at": string;
          "updated_at": string;
        };
        Insert: {
          "id"?: string;
          "organization_id": string;
          "shop_id": string;
          "customer_id": string;
          "order_id"?: string | null;
          "logistics_task_id"?: string | null;
          "conversation_type"?: string;
          "status"?: string;
          "assigned_to"?: string | null;
          "last_message_id"?: string | null;
          "last_message_at"?: string | null;
          "last_message_preview"?: string | null;
          "created_at"?: string;
          "updated_at"?: string;
        };
        Update: {
          "id"?: string;
          "organization_id"?: string;
          "shop_id"?: string;
          "customer_id"?: string;
          "order_id"?: string | null;
          "logistics_task_id"?: string | null;
          "conversation_type"?: string;
          "status"?: string;
          "assigned_to"?: string | null;
          "last_message_id"?: string | null;
          "last_message_at"?: string | null;
          "last_message_preview"?: string | null;
          "created_at"?: string;
          "updated_at"?: string;
        };
        Relationships: [
          {
            foreignKeyName: "conversations_assigned_to_fkey";
            columns: ["assigned_to"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "conversations_last_message_fk";
            columns: ["organization_id","shop_id","customer_id","id","last_message_id"];
            isOneToOne: false;
            referencedRelation: "messages";
            referencedColumns: ["organization_id","shop_id","customer_id","conversation_id","id"];
          },
          {
            foreignKeyName: "conversations_organization_id_customer_id_fkey";
            columns: ["organization_id","customer_id"];
            isOneToOne: false;
            referencedRelation: "customers";
            referencedColumns: ["organization_id","id"];
          },
          {
            foreignKeyName: "conversations_organization_id_shop_id_customer_id_logistic_fkey";
            columns: ["organization_id","shop_id","customer_id","logistics_task_id"];
            isOneToOne: false;
            referencedRelation: "logistics_tasks";
            referencedColumns: ["organization_id","shop_id","customer_id","id"];
          },
          {
            foreignKeyName: "conversations_organization_id_shop_id_customer_id_order_id_fkey";
            columns: ["organization_id","shop_id","customer_id","order_id"];
            isOneToOne: false;
            referencedRelation: "orders";
            referencedColumns: ["organization_id","shop_id","customer_id","id"];
          },
          {
            foreignKeyName: "conversations_organization_id_shop_id_fkey";
            columns: ["organization_id","shop_id"];
            isOneToOne: false;
            referencedRelation: "shops";
            referencedColumns: ["organization_id","id"];
          }
        ];
      };
      "customer_account_links": {
        Row: {
          "id": string;
          "organization_id": string;
          "customer_id": string;
          "user_id": string;
          "verified_phone_e164": string;
          "status": string;
          "verified_at": string;
          "revoked_at": string | null;
          "created_at": string;
          "updated_at": string;
        };
        Insert: {
          "id"?: string;
          "organization_id": string;
          "customer_id": string;
          "user_id": string;
          "verified_phone_e164": string;
          "status"?: string;
          "verified_at"?: string;
          "revoked_at"?: string | null;
          "created_at"?: string;
          "updated_at"?: string;
        };
        Update: {
          "id"?: string;
          "organization_id"?: string;
          "customer_id"?: string;
          "user_id"?: string;
          "verified_phone_e164"?: string;
          "status"?: string;
          "verified_at"?: string;
          "revoked_at"?: string | null;
          "created_at"?: string;
          "updated_at"?: string;
        };
        Relationships: [
          {
            foreignKeyName: "customer_account_links_organization_id_customer_id_fkey";
            columns: ["organization_id","customer_id"];
            isOneToOne: false;
            referencedRelation: "customers";
            referencedColumns: ["organization_id","id"];
          },
          {
            foreignKeyName: "customer_account_links_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["user_id"];
          }
        ];
      };
      "customer_link_invitations": {
        Row: {
          "id": string;
          "organization_id": string;
          "shop_id": string;
          "customer_id": string;
          "invited_phone_e164": string | null;
          "token_hash": string;
          "created_by": string;
          "expires_at": string;
          "accepted_at": string | null;
          "accepted_user_id": string | null;
          "revoked_at": string | null;
          "created_at": string;
          "updated_at": string;
        };
        Insert: {
          "id"?: string;
          "organization_id": string;
          "shop_id": string;
          "customer_id": string;
          "invited_phone_e164"?: string | null;
          "token_hash": string;
          "created_by": string;
          "expires_at": string;
          "accepted_at"?: string | null;
          "accepted_user_id"?: string | null;
          "revoked_at"?: string | null;
          "created_at"?: string;
          "updated_at"?: string;
        };
        Update: {
          "id"?: string;
          "organization_id"?: string;
          "shop_id"?: string;
          "customer_id"?: string;
          "invited_phone_e164"?: string | null;
          "token_hash"?: string;
          "created_by"?: string;
          "expires_at"?: string;
          "accepted_at"?: string | null;
          "accepted_user_id"?: string | null;
          "revoked_at"?: string | null;
          "created_at"?: string;
          "updated_at"?: string;
        };
        Relationships: [
          {
            foreignKeyName: "customer_link_invitations_organization_id_customer_id_fkey";
            columns: ["organization_id","customer_id"];
            isOneToOne: false;
            referencedRelation: "customers";
            referencedColumns: ["organization_id","id"];
          },
          {
            foreignKeyName: "customer_link_invitations_shop_id_fkey";
            columns: ["shop_id"];
            isOneToOne: false;
            referencedRelation: "shops";
            referencedColumns: ["id"];
          }
        ];
      };
      "customer_link_requests": {
        Row: {
          "id": string;
          "organization_id": string;
          "shop_id": string;
          "user_id": string;
          "submitted_name": string;
          "submitted_email": string;
          "submitted_phone_e164": string;
          "matched_customer_id": string | null;
          "status": string;
          "verification_method": string | null;
          "verified_phone_e164": string | null;
          "reviewed_by": string | null;
          "reviewed_at": string | null;
          "rejection_reason_code": string | null;
          "rejection_message": string | null;
          "created_at": string;
          "updated_at": string;
        };
        Insert: {
          "id"?: string;
          "organization_id": string;
          "shop_id": string;
          "user_id": string;
          "submitted_name": string;
          "submitted_email": string;
          "submitted_phone_e164": string;
          "matched_customer_id"?: string | null;
          "status"?: string;
          "verification_method"?: string | null;
          "verified_phone_e164"?: string | null;
          "reviewed_by"?: string | null;
          "reviewed_at"?: string | null;
          "rejection_reason_code"?: string | null;
          "rejection_message"?: string | null;
          "created_at"?: string;
          "updated_at"?: string;
        };
        Update: {
          "id"?: string;
          "organization_id"?: string;
          "shop_id"?: string;
          "user_id"?: string;
          "submitted_name"?: string;
          "submitted_email"?: string;
          "submitted_phone_e164"?: string;
          "matched_customer_id"?: string | null;
          "status"?: string;
          "verification_method"?: string | null;
          "verified_phone_e164"?: string | null;
          "reviewed_by"?: string | null;
          "reviewed_at"?: string | null;
          "rejection_reason_code"?: string | null;
          "rejection_message"?: string | null;
          "created_at"?: string;
          "updated_at"?: string;
        };
        Relationships: [
          {
            foreignKeyName: "customer_link_requests_org_customer_fk";
            columns: ["organization_id","matched_customer_id"];
            isOneToOne: false;
            referencedRelation: "customers";
            referencedColumns: ["organization_id","id"];
          },
          {
            foreignKeyName: "customer_link_requests_org_shop_fk";
            columns: ["organization_id","shop_id"];
            isOneToOne: false;
            referencedRelation: "shops";
            referencedColumns: ["organization_id","id"];
          },
          {
            foreignKeyName: "customer_link_requests_reviewed_by_fkey";
            columns: ["reviewed_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "customer_link_requests_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["user_id"];
          }
        ];
      };
      "customers": {
        Row: {
          "id": string;
          "organization_id": string;
          "legacy_id": string | null;
          "full_name": string;
          "phone_display": string;
          "phone_e164": string | null;
          "address": string | null;
          "deposits_count": number;
          "balance_xof": number;
          "loyalty_discount_percent": number;
          "is_vip": boolean;
          "created_at": string;
          "updated_at": string;
        };
        Insert: {
          "id"?: string;
          "organization_id": string;
          "legacy_id"?: string | null;
          "full_name": string;
          "phone_display": string;
          "phone_e164"?: string | null;
          "address"?: string | null;
          "deposits_count"?: number;
          "balance_xof"?: number;
          "loyalty_discount_percent"?: number;
          "is_vip"?: boolean;
          "created_at"?: string;
          "updated_at"?: string;
        };
        Update: {
          "id"?: string;
          "organization_id"?: string;
          "legacy_id"?: string | null;
          "full_name"?: string;
          "phone_display"?: string;
          "phone_e164"?: string | null;
          "address"?: string | null;
          "deposits_count"?: number;
          "balance_xof"?: number;
          "loyalty_discount_percent"?: number;
          "is_vip"?: boolean;
          "created_at"?: string;
          "updated_at"?: string;
        };
        Relationships: [
          {
            foreignKeyName: "customers_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          }
        ];
      };
      "delivery_requests": {
        Row: {
          "id": string;
          "organization_id": string;
          "shop_id": string;
          "customer_id": string;
          "order_id": string;
          "task_id": string | null;
          "requested_address": string;
          "requested_address_details": string | null;
          "requested_date": string;
          "requested_time_slot": string;
          "status": string;
          "note": string | null;
          "proof_recipient_name": string | null;
          "proof_code": string | null;
          "proof_notes": string | null;
          "proof_recorded_at": string | null;
          "created_by": string | null;
          "created_at": string;
          "updated_at": string;
        };
        Insert: {
          "id"?: string;
          "organization_id": string;
          "shop_id": string;
          "customer_id": string;
          "order_id": string;
          "task_id"?: string | null;
          "requested_address": string;
          "requested_address_details"?: string | null;
          "requested_date": string;
          "requested_time_slot": string;
          "status"?: string;
          "note"?: string | null;
          "proof_recipient_name"?: string | null;
          "proof_code"?: string | null;
          "proof_notes"?: string | null;
          "proof_recorded_at"?: string | null;
          "created_by"?: string | null;
          "created_at"?: string;
          "updated_at"?: string;
        };
        Update: {
          "id"?: string;
          "organization_id"?: string;
          "shop_id"?: string;
          "customer_id"?: string;
          "order_id"?: string;
          "task_id"?: string | null;
          "requested_address"?: string;
          "requested_address_details"?: string | null;
          "requested_date"?: string;
          "requested_time_slot"?: string;
          "status"?: string;
          "note"?: string | null;
          "proof_recipient_name"?: string | null;
          "proof_code"?: string | null;
          "proof_notes"?: string | null;
          "proof_recorded_at"?: string | null;
          "created_by"?: string | null;
          "created_at"?: string;
          "updated_at"?: string;
        };
        Relationships: [
          {
            foreignKeyName: "delivery_requests_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "delivery_requests_organization_id_shop_id_customer_id_orde_fkey";
            columns: ["organization_id","shop_id","customer_id","order_id"];
            isOneToOne: false;
            referencedRelation: "orders";
            referencedColumns: ["organization_id","shop_id","customer_id","id"];
          },
          {
            foreignKeyName: "delivery_requests_organization_id_shop_id_customer_id_task_fkey";
            columns: ["organization_id","shop_id","customer_id","task_id"];
            isOneToOne: false;
            referencedRelation: "logistics_tasks";
            referencedColumns: ["organization_id","shop_id","customer_id","id"];
          },
          {
            foreignKeyName: "delivery_requests_organization_id_shop_id_fkey";
            columns: ["organization_id","shop_id"];
            isOneToOne: false;
            referencedRelation: "shops";
            referencedColumns: ["organization_id","id"];
          }
        ];
      };
      "employees": {
        Row: {
          "id": string;
          "organization_id": string;
          "shop_id": string;
          "legacy_id": string | null;
          "full_name": string;
          "phone_display": string | null;
          "position": string;
          "status": string;
          "hired_on": string | null;
          "notes": string | null;
          "created_at": string;
          "updated_at": string;
        };
        Insert: {
          "id"?: string;
          "organization_id": string;
          "shop_id": string;
          "legacy_id"?: string | null;
          "full_name": string;
          "phone_display"?: string | null;
          "position": string;
          "status"?: string;
          "hired_on"?: string | null;
          "notes"?: string | null;
          "created_at"?: string;
          "updated_at"?: string;
        };
        Update: {
          "id"?: string;
          "organization_id"?: string;
          "shop_id"?: string;
          "legacy_id"?: string | null;
          "full_name"?: string;
          "phone_display"?: string | null;
          "position"?: string;
          "status"?: string;
          "hired_on"?: string | null;
          "notes"?: string | null;
          "created_at"?: string;
          "updated_at"?: string;
        };
        Relationships: [
          {
            foreignKeyName: "employees_organization_id_shop_id_fkey";
            columns: ["organization_id","shop_id"];
            isOneToOne: false;
            referencedRelation: "shops";
            referencedColumns: ["organization_id","id"];
          }
        ];
      };
      "expense_categories": {
        Row: {
          "id": string;
          "organization_id": string;
          "legacy_id": string | null;
          "label": string;
          "is_active": boolean;
          "created_at": string;
          "updated_at": string;
        };
        Insert: {
          "id"?: string;
          "organization_id": string;
          "legacy_id"?: string | null;
          "label": string;
          "is_active"?: boolean;
          "created_at"?: string;
          "updated_at"?: string;
        };
        Update: {
          "id"?: string;
          "organization_id"?: string;
          "legacy_id"?: string | null;
          "label"?: string;
          "is_active"?: boolean;
          "created_at"?: string;
          "updated_at"?: string;
        };
        Relationships: [
          {
            foreignKeyName: "expense_categories_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          }
        ];
      };
      "expenses": {
        Row: {
          "id": string;
          "organization_id": string;
          "shop_id": string;
          "category_id": string;
          "legacy_id": string | null;
          "label": string;
          "amount_xof": number;
          "business_date": string;
          "payment_method": string;
          "supplier": string | null;
          "reference": string | null;
          "description": string | null;
          "status": string;
          "cancellation_reason": string | null;
          "created_by": string | null;
          "created_at": string;
          "updated_at": string;
        };
        Insert: {
          "id"?: string;
          "organization_id": string;
          "shop_id": string;
          "category_id": string;
          "legacy_id"?: string | null;
          "label": string;
          "amount_xof": number;
          "business_date": string;
          "payment_method": string;
          "supplier"?: string | null;
          "reference"?: string | null;
          "description"?: string | null;
          "status"?: string;
          "cancellation_reason"?: string | null;
          "created_by"?: string | null;
          "created_at"?: string;
          "updated_at"?: string;
        };
        Update: {
          "id"?: string;
          "organization_id"?: string;
          "shop_id"?: string;
          "category_id"?: string;
          "legacy_id"?: string | null;
          "label"?: string;
          "amount_xof"?: number;
          "business_date"?: string;
          "payment_method"?: string;
          "supplier"?: string | null;
          "reference"?: string | null;
          "description"?: string | null;
          "status"?: string;
          "cancellation_reason"?: string | null;
          "created_by"?: string | null;
          "created_at"?: string;
          "updated_at"?: string;
        };
        Relationships: [
          {
            foreignKeyName: "expenses_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "expenses_organization_id_category_id_fkey";
            columns: ["organization_id","category_id"];
            isOneToOne: false;
            referencedRelation: "expense_categories";
            referencedColumns: ["organization_id","id"];
          },
          {
            foreignKeyName: "expenses_organization_id_shop_id_fkey";
            columns: ["organization_id","shop_id"];
            isOneToOne: false;
            referencedRelation: "shops";
            referencedColumns: ["organization_id","id"];
          }
        ];
      };
      "invitations": {
        Row: {
          "id": string;
          "organization_id": string;
          "shop_id": string | null;
          "email": string | null;
          "phone_e164": string | null;
          "role": string;
          "token_hash": string;
          "invited_by": string | null;
          "expires_at": string;
          "accepted_at": string | null;
          "revoked_at": string | null;
          "created_at": string;
          "employee_id": string | null;
        };
        Insert: {
          "id"?: string;
          "organization_id": string;
          "shop_id"?: string | null;
          "email"?: string | null;
          "phone_e164"?: string | null;
          "role": string;
          "token_hash": string;
          "invited_by"?: string | null;
          "expires_at": string;
          "accepted_at"?: string | null;
          "revoked_at"?: string | null;
          "created_at"?: string;
          "employee_id"?: string | null;
        };
        Update: {
          "id"?: string;
          "organization_id"?: string;
          "shop_id"?: string | null;
          "email"?: string | null;
          "phone_e164"?: string | null;
          "role"?: string;
          "token_hash"?: string;
          "invited_by"?: string | null;
          "expires_at"?: string;
          "accepted_at"?: string | null;
          "revoked_at"?: string | null;
          "created_at"?: string;
          "employee_id"?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "invitations_employee_fk";
            columns: ["organization_id","shop_id","employee_id"];
            isOneToOne: false;
            referencedRelation: "employees";
            referencedColumns: ["organization_id","shop_id","id"];
          },
          {
            foreignKeyName: "invitations_invited_by_fkey";
            columns: ["invited_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "invitations_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "invitations_organization_id_shop_id_fkey";
            columns: ["organization_id","shop_id"];
            isOneToOne: false;
            referencedRelation: "shops";
            referencedColumns: ["organization_id","id"];
          }
        ];
      };
      "logistics_tasks": {
        Row: {
          "id": string;
          "organization_id": string;
          "shop_id": string;
          "legacy_id": string | null;
          "kind": string;
          "status": string;
          "customer_id": string;
          "customer_name_snapshot": string;
          "customer_phone_snapshot": string;
          "address": string;
          "address_details": string | null;
          "scheduled_date": string;
          "time_slot": string;
          "assigned_employee_id": string | null;
          "assigned_employee_name_snapshot": string | null;
          "order_id": string | null;
          "order_ticket_label_snapshot": string | null;
          "fee_xof": number;
          "estimated_bags": number | null;
          "collected_bags": number | null;
          "instructions": string | null;
          "issue_reason": string | null;
          "issue_notes": string | null;
          "started_at": string | null;
          "completed_at": string | null;
          "collected_amount_xof": number | null;
          "collected_payment_method": string | null;
          "created_by": string | null;
          "created_at": string;
          "updated_at": string;
          "arrived_at": string | null;
        };
        Insert: {
          "id"?: string;
          "organization_id": string;
          "shop_id": string;
          "legacy_id"?: string | null;
          "kind": string;
          "status"?: string;
          "customer_id": string;
          "customer_name_snapshot": string;
          "customer_phone_snapshot": string;
          "address": string;
          "address_details"?: string | null;
          "scheduled_date": string;
          "time_slot": string;
          "assigned_employee_id"?: string | null;
          "assigned_employee_name_snapshot"?: string | null;
          "order_id"?: string | null;
          "order_ticket_label_snapshot"?: string | null;
          "fee_xof"?: number;
          "estimated_bags"?: number | null;
          "collected_bags"?: number | null;
          "instructions"?: string | null;
          "issue_reason"?: string | null;
          "issue_notes"?: string | null;
          "started_at"?: string | null;
          "completed_at"?: string | null;
          "collected_amount_xof"?: number | null;
          "collected_payment_method"?: string | null;
          "created_by"?: string | null;
          "created_at"?: string;
          "updated_at"?: string;
          "arrived_at"?: string | null;
        };
        Update: {
          "id"?: string;
          "organization_id"?: string;
          "shop_id"?: string;
          "legacy_id"?: string | null;
          "kind"?: string;
          "status"?: string;
          "customer_id"?: string;
          "customer_name_snapshot"?: string;
          "customer_phone_snapshot"?: string;
          "address"?: string;
          "address_details"?: string | null;
          "scheduled_date"?: string;
          "time_slot"?: string;
          "assigned_employee_id"?: string | null;
          "assigned_employee_name_snapshot"?: string | null;
          "order_id"?: string | null;
          "order_ticket_label_snapshot"?: string | null;
          "fee_xof"?: number;
          "estimated_bags"?: number | null;
          "collected_bags"?: number | null;
          "instructions"?: string | null;
          "issue_reason"?: string | null;
          "issue_notes"?: string | null;
          "started_at"?: string | null;
          "completed_at"?: string | null;
          "collected_amount_xof"?: number | null;
          "collected_payment_method"?: string | null;
          "created_by"?: string | null;
          "created_at"?: string;
          "updated_at"?: string;
          "arrived_at"?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "logistics_tasks_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "logistics_tasks_organization_id_customer_id_fkey";
            columns: ["organization_id","customer_id"];
            isOneToOne: false;
            referencedRelation: "customers";
            referencedColumns: ["organization_id","id"];
          },
          {
            foreignKeyName: "logistics_tasks_organization_id_shop_id_assigned_employee__fkey";
            columns: ["organization_id","shop_id","assigned_employee_id"];
            isOneToOne: false;
            referencedRelation: "employees";
            referencedColumns: ["organization_id","shop_id","id"];
          },
          {
            foreignKeyName: "logistics_tasks_organization_id_shop_id_customer_id_order__fkey";
            columns: ["organization_id","shop_id","customer_id","order_id"];
            isOneToOne: false;
            referencedRelation: "orders";
            referencedColumns: ["organization_id","shop_id","customer_id","id"];
          },
          {
            foreignKeyName: "logistics_tasks_organization_id_shop_id_fkey";
            columns: ["organization_id","shop_id"];
            isOneToOne: false;
            referencedRelation: "shops";
            referencedColumns: ["organization_id","id"];
          }
        ];
      };
      "memberships": {
        Row: {
          "id": string;
          "organization_id": string;
          "shop_id": string | null;
          "user_id": string;
          "employee_id": string | null;
          "role": string;
          "status": string;
          "created_at": string;
          "updated_at": string;
        };
        Insert: {
          "id"?: string;
          "organization_id": string;
          "shop_id"?: string | null;
          "user_id": string;
          "employee_id"?: string | null;
          "role": string;
          "status"?: string;
          "created_at"?: string;
          "updated_at"?: string;
        };
        Update: {
          "id"?: string;
          "organization_id"?: string;
          "shop_id"?: string | null;
          "user_id"?: string;
          "employee_id"?: string | null;
          "role"?: string;
          "status"?: string;
          "created_at"?: string;
          "updated_at"?: string;
        };
        Relationships: [
          {
            foreignKeyName: "memberships_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "memberships_organization_id_shop_id_employee_id_fkey";
            columns: ["organization_id","shop_id","employee_id"];
            isOneToOne: false;
            referencedRelation: "employees";
            referencedColumns: ["organization_id","shop_id","id"];
          },
          {
            foreignKeyName: "memberships_organization_id_shop_id_fkey";
            columns: ["organization_id","shop_id"];
            isOneToOne: false;
            referencedRelation: "shops";
            referencedColumns: ["organization_id","id"];
          },
          {
            foreignKeyName: "memberships_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["user_id"];
          }
        ];
      };
      "message_templates": {
        Row: {
          "id": string;
          "organization_id": string;
          "shop_id": string;
          "event_key": string;
          "channel": string;
          "locale": string;
          "subject": string | null;
          "body": string;
          "allowed_variables": Json;
          "status": string;
          "provider_status": string | null;
          "version": number;
          "created_at": string;
          "updated_at": string;
        };
        Insert: {
          "id"?: string;
          "organization_id": string;
          "shop_id": string;
          "event_key": string;
          "channel": string;
          "locale"?: string;
          "subject"?: string | null;
          "body": string;
          "allowed_variables"?: Json;
          "status"?: string;
          "provider_status"?: string | null;
          "version"?: number;
          "created_at"?: string;
          "updated_at"?: string;
        };
        Update: {
          "id"?: string;
          "organization_id"?: string;
          "shop_id"?: string;
          "event_key"?: string;
          "channel"?: string;
          "locale"?: string;
          "subject"?: string | null;
          "body"?: string;
          "allowed_variables"?: Json;
          "status"?: string;
          "provider_status"?: string | null;
          "version"?: number;
          "created_at"?: string;
          "updated_at"?: string;
        };
        Relationships: [
          {
            foreignKeyName: "message_templates_organization_id_shop_id_fkey";
            columns: ["organization_id","shop_id"];
            isOneToOne: false;
            referencedRelation: "shops";
            referencedColumns: ["organization_id","id"];
          }
        ];
      };
      "messages": {
        Row: {
          "id": string;
          "organization_id": string;
          "shop_id": string;
          "customer_id": string;
          "conversation_id": string;
          "sender_type": string;
          "sender_user_id": string | null;
          "message_kind": string;
          "body": string;
          "event_key": string | null;
          "metadata": Json;
          "client_idempotency_key": string | null;
          "created_at": string;
        };
        Insert: {
          "id"?: string;
          "organization_id": string;
          "shop_id": string;
          "customer_id": string;
          "conversation_id": string;
          "sender_type": string;
          "sender_user_id"?: string | null;
          "message_kind"?: string;
          "body": string;
          "event_key"?: string | null;
          "metadata"?: Json;
          "client_idempotency_key"?: string | null;
          "created_at"?: string;
        };
        Update: {
          "id"?: string;
          "organization_id"?: string;
          "shop_id"?: string;
          "customer_id"?: string;
          "conversation_id"?: string;
          "sender_type"?: string;
          "sender_user_id"?: string | null;
          "message_kind"?: string;
          "body"?: string;
          "event_key"?: string | null;
          "metadata"?: Json;
          "client_idempotency_key"?: string | null;
          "created_at"?: string;
        };
        Relationships: [
          {
            foreignKeyName: "messages_organization_id_shop_id_customer_id_conversation__fkey";
            columns: ["organization_id","shop_id","customer_id","conversation_id"];
            isOneToOne: false;
            referencedRelation: "conversations";
            referencedColumns: ["organization_id","shop_id","customer_id","id"];
          },
          {
            foreignKeyName: "messages_sender_user_id_fkey";
            columns: ["sender_user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["user_id"];
          }
        ];
      };
      "messaging_channels": {
        Row: {
          "id": string;
          "organization_id": string;
          "shop_id": string;
          "channel": string;
          "provider": string;
          "sender_identifier": string;
          "credential_secret_ref": string | null;
          "status": string;
          "daily_limit": number | null;
          "created_at": string;
          "updated_at": string;
        };
        Insert: {
          "id"?: string;
          "organization_id": string;
          "shop_id": string;
          "channel": string;
          "provider": string;
          "sender_identifier": string;
          "credential_secret_ref"?: string | null;
          "status"?: string;
          "daily_limit"?: number | null;
          "created_at"?: string;
          "updated_at"?: string;
        };
        Update: {
          "id"?: string;
          "organization_id"?: string;
          "shop_id"?: string;
          "channel"?: string;
          "provider"?: string;
          "sender_identifier"?: string;
          "credential_secret_ref"?: string | null;
          "status"?: string;
          "daily_limit"?: number | null;
          "created_at"?: string;
          "updated_at"?: string;
        };
        Relationships: [
          {
            foreignKeyName: "messaging_channels_organization_id_shop_id_fkey";
            columns: ["organization_id","shop_id"];
            isOneToOne: false;
            referencedRelation: "shops";
            referencedColumns: ["organization_id","id"];
          }
        ];
      };
      "notification_deliveries": {
        Row: {
          "id": string;
          "outbox_id": string;
          "channel": string;
          "provider": string | null;
          "provider_message_id": string | null;
          "status": string;
          "attempt_number": number;
          "error_code": string | null;
          "error_message": string | null;
          "sent_at": string | null;
          "delivered_at": string | null;
          "read_at": string | null;
          "created_at": string;
          "updated_at": string;
        };
        Insert: {
          "id"?: string;
          "outbox_id": string;
          "channel": string;
          "provider"?: string | null;
          "provider_message_id"?: string | null;
          "status"?: string;
          "attempt_number"?: number;
          "error_code"?: string | null;
          "error_message"?: string | null;
          "sent_at"?: string | null;
          "delivered_at"?: string | null;
          "read_at"?: string | null;
          "created_at"?: string;
          "updated_at"?: string;
        };
        Update: {
          "id"?: string;
          "outbox_id"?: string;
          "channel"?: string;
          "provider"?: string | null;
          "provider_message_id"?: string | null;
          "status"?: string;
          "attempt_number"?: number;
          "error_code"?: string | null;
          "error_message"?: string | null;
          "sent_at"?: string | null;
          "delivered_at"?: string | null;
          "read_at"?: string | null;
          "created_at"?: string;
          "updated_at"?: string;
        };
        Relationships: [
          {
            foreignKeyName: "notification_deliveries_outbox_id_fkey";
            columns: ["outbox_id"];
            isOneToOne: false;
            referencedRelation: "notification_outbox";
            referencedColumns: ["id"];
          }
        ];
      };
      "notification_outbox": {
        Row: {
          "id": string;
          "organization_id": string | null;
          "shop_id": string | null;
          "customer_id": string | null;
          "recipient_user_id": string | null;
          "event_key": string;
          "aggregate_type": string | null;
          "aggregate_id": string | null;
          "conversation_id": string | null;
          "payload": Json;
          "requested_channels": Json;
          "status": string;
          "scheduled_for": string;
          "attempts": number;
          "last_error": string | null;
          "created_at": string;
          "updated_at": string;
        };
        Insert: {
          "id"?: string;
          "organization_id"?: string | null;
          "shop_id"?: string | null;
          "customer_id"?: string | null;
          "recipient_user_id"?: string | null;
          "event_key": string;
          "aggregate_type"?: string | null;
          "aggregate_id"?: string | null;
          "conversation_id"?: string | null;
          "payload"?: Json;
          "requested_channels"?: Json;
          "status"?: string;
          "scheduled_for"?: string;
          "attempts"?: number;
          "last_error"?: string | null;
          "created_at"?: string;
          "updated_at"?: string;
        };
        Update: {
          "id"?: string;
          "organization_id"?: string | null;
          "shop_id"?: string | null;
          "customer_id"?: string | null;
          "recipient_user_id"?: string | null;
          "event_key"?: string;
          "aggregate_type"?: string | null;
          "aggregate_id"?: string | null;
          "conversation_id"?: string | null;
          "payload"?: Json;
          "requested_channels"?: Json;
          "status"?: string;
          "scheduled_for"?: string;
          "attempts"?: number;
          "last_error"?: string | null;
          "created_at"?: string;
          "updated_at"?: string;
        };
        Relationships: [
          {
            foreignKeyName: "notification_outbox_conversation_id_fkey";
            columns: ["conversation_id"];
            isOneToOne: false;
            referencedRelation: "conversations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "notification_outbox_organization_id_customer_id_fkey";
            columns: ["organization_id","customer_id"];
            isOneToOne: false;
            referencedRelation: "customers";
            referencedColumns: ["organization_id","id"];
          },
          {
            foreignKeyName: "notification_outbox_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "notification_outbox_organization_id_shop_id_fkey";
            columns: ["organization_id","shop_id"];
            isOneToOne: false;
            referencedRelation: "shops";
            referencedColumns: ["organization_id","id"];
          },
          {
            foreignKeyName: "notification_outbox_recipient_user_id_fkey";
            columns: ["recipient_user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["user_id"];
          }
        ];
      };
      "order_events": {
        Row: {
          "id": string;
          "organization_id": string;
          "shop_id": string;
          "order_id": string;
          "event_type": string;
          "from_status": string | null;
          "to_status": string | null;
          "visibility": string;
          "actor_type": string;
          "actor_user_id": string | null;
          "payload": Json;
          "created_at": string;
        };
        Insert: {
          "id"?: string;
          "organization_id": string;
          "shop_id": string;
          "order_id": string;
          "event_type": string;
          "from_status"?: string | null;
          "to_status"?: string | null;
          "visibility"?: string;
          "actor_type"?: string;
          "actor_user_id"?: string | null;
          "payload"?: Json;
          "created_at"?: string;
        };
        Update: {
          "id"?: string;
          "organization_id"?: string;
          "shop_id"?: string;
          "order_id"?: string;
          "event_type"?: string;
          "from_status"?: string | null;
          "to_status"?: string | null;
          "visibility"?: string;
          "actor_type"?: string;
          "actor_user_id"?: string | null;
          "payload"?: Json;
          "created_at"?: string;
        };
        Relationships: [
          {
            foreignKeyName: "order_events_actor_user_id_fkey";
            columns: ["actor_user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "order_events_organization_id_shop_id_order_id_fkey";
            columns: ["organization_id","shop_id","order_id"];
            isOneToOne: false;
            referencedRelation: "orders";
            referencedColumns: ["organization_id","shop_id","id"];
          }
        ];
      };
      "order_line_operations": {
        Row: {
          "id": string;
          "organization_id": string;
          "shop_id": string;
          "order_id": string;
          "line_index": number;
          "operation": string;
          "step_order": number;
          "status": string;
          "completed_by": string | null;
          "completed_at": string | null;
        };
        Insert: {
          "id"?: string;
          "organization_id": string;
          "shop_id": string;
          "order_id": string;
          "line_index": number;
          "operation": string;
          "step_order": number;
          "status"?: string;
          "completed_by"?: string | null;
          "completed_at"?: string | null;
        };
        Update: {
          "id"?: string;
          "organization_id"?: string;
          "shop_id"?: string;
          "order_id"?: string;
          "line_index"?: number;
          "operation"?: string;
          "step_order"?: number;
          "status"?: string;
          "completed_by"?: string | null;
          "completed_at"?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "order_line_operations_completed_by_fkey";
            columns: ["completed_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "order_line_operations_order_id_fkey";
            columns: ["order_id"];
            isOneToOne: false;
            referencedRelation: "orders";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "order_line_operations_organization_id_shop_id_fkey";
            columns: ["organization_id","shop_id"];
            isOneToOne: false;
            referencedRelation: "shops";
            referencedColumns: ["organization_id","id"];
          },
          {
            foreignKeyName: "order_line_operations_organization_id_shop_id_order_id_fkey";
            columns: ["organization_id","shop_id","order_id"];
            isOneToOne: false;
            referencedRelation: "orders";
            referencedColumns: ["organization_id","shop_id","id"];
          }
        ];
      };
      "order_ticket_documents": {
        Row: {
          "id": string;
          "organization_id": string;
          "shop_id": string;
          "customer_id": string;
          "order_id": string;
          "ticket_label": string;
          "total_xof": number;
          "lines_count": number;
          "issued_at": string;
        };
        Insert: {
          "id"?: string;
          "organization_id": string;
          "shop_id": string;
          "customer_id": string;
          "order_id": string;
          "ticket_label": string;
          "total_xof": number;
          "lines_count": number;
          "issued_at"?: string;
        };
        Update: {
          "id"?: string;
          "organization_id"?: string;
          "shop_id"?: string;
          "customer_id"?: string;
          "order_id"?: string;
          "ticket_label"?: string;
          "total_xof"?: number;
          "lines_count"?: number;
          "issued_at"?: string;
        };
        Relationships: [
          {
            foreignKeyName: "order_ticket_documents_organization_id_shop_id_customer_id_fkey";
            columns: ["organization_id","shop_id","customer_id","order_id"];
            isOneToOne: false;
            referencedRelation: "orders";
            referencedColumns: ["organization_id","shop_id","customer_id","id"];
          },
          {
            foreignKeyName: "order_ticket_documents_organization_id_shop_id_fkey";
            columns: ["organization_id","shop_id"];
            isOneToOne: false;
            referencedRelation: "shops";
            referencedColumns: ["organization_id","id"];
          }
        ];
      };
      "orders": {
        Row: {
          "id": string;
          "organization_id": string;
          "shop_id": string;
          "customer_id": string;
          "legacy_id": string | null;
          "ticket_number": number;
          "ticket_label": string | null;
          "service_category": string;
          "customer_name_snapshot": string;
          "customer_phone_snapshot": string;
          "customer_address_snapshot": string | null;
          "lines": Json;
          "subtotal_xof": number;
          "service_fees_xof": number;
          "collection_fee_xof": number;
          "delivery_fee_xof": number;
          "discount_xof": number;
          "total_xof": number;
          "deposit_paid_xof": number;
          "remaining_balance_xof": number | null;
          "payment_method": string | null;
          "status": string;
          "received_at": string;
          "promised_at": string;
          "ready_at": string | null;
          "delivered_at": string | null;
          "notes": string | null;
          "is_late": boolean;
          "is_urgent": boolean;
          "rack_location_snapshot": string | null;
          "storage_location_id": string | null;
          "storage_location_code_snapshot": string | null;
          "storage_location_label_snapshot": string | null;
          "storage_package_count": number | null;
          "storage_notes": string | null;
          "stored_at": string | null;
          "machine_assigned": string | null;
          "assignee_name_snapshot": string | null;
          "progress_percent": number | null;
          "legacy_sms_sent": boolean;
          "origin": string;
          "fulfillment_method": string;
          "collection_address_snapshot": string | null;
          "collection_address_details_snapshot": string | null;
          "collection_date": string | null;
          "collection_time_slot": string | null;
          "delivery_address_snapshot": string | null;
          "delivery_address_details_snapshot": string | null;
          "delivery_date": string | null;
          "delivery_time_slot": string | null;
          "created_by": string | null;
          "created_at": string;
          "updated_at": string;
          "idempotency_key": string | null;
        };
        Insert: {
          "id"?: string;
          "organization_id": string;
          "shop_id": string;
          "customer_id": string;
          "legacy_id"?: string | null;
          "ticket_number": number;
          "ticket_label"?: string | null;
          "service_category"?: string;
          "customer_name_snapshot": string;
          "customer_phone_snapshot": string;
          "customer_address_snapshot"?: string | null;
          "lines": Json;
          "subtotal_xof": number;
          "service_fees_xof"?: number;
          "collection_fee_xof"?: number;
          "delivery_fee_xof"?: number;
          "discount_xof"?: number;
          "total_xof": number;
          "deposit_paid_xof"?: number;
          "remaining_balance_xof"?: number | null;
          "payment_method"?: string | null;
          "status"?: string;
          "received_at"?: string;
          "promised_at": string;
          "ready_at"?: string | null;
          "delivered_at"?: string | null;
          "notes"?: string | null;
          "is_late"?: boolean;
          "is_urgent"?: boolean;
          "rack_location_snapshot"?: string | null;
          "storage_location_id"?: string | null;
          "storage_location_code_snapshot"?: string | null;
          "storage_location_label_snapshot"?: string | null;
          "storage_package_count"?: number | null;
          "storage_notes"?: string | null;
          "stored_at"?: string | null;
          "machine_assigned"?: string | null;
          "assignee_name_snapshot"?: string | null;
          "progress_percent"?: number | null;
          "legacy_sms_sent"?: boolean;
          "origin"?: string;
          "fulfillment_method"?: string;
          "collection_address_snapshot"?: string | null;
          "collection_address_details_snapshot"?: string | null;
          "collection_date"?: string | null;
          "collection_time_slot"?: string | null;
          "delivery_address_snapshot"?: string | null;
          "delivery_address_details_snapshot"?: string | null;
          "delivery_date"?: string | null;
          "delivery_time_slot"?: string | null;
          "created_by"?: string | null;
          "created_at"?: string;
          "updated_at"?: string;
          "idempotency_key"?: string | null;
        };
        Update: {
          "id"?: string;
          "organization_id"?: string;
          "shop_id"?: string;
          "customer_id"?: string;
          "legacy_id"?: string | null;
          "ticket_number"?: number;
          "ticket_label"?: string | null;
          "service_category"?: string;
          "customer_name_snapshot"?: string;
          "customer_phone_snapshot"?: string;
          "customer_address_snapshot"?: string | null;
          "lines"?: Json;
          "subtotal_xof"?: number;
          "service_fees_xof"?: number;
          "collection_fee_xof"?: number;
          "delivery_fee_xof"?: number;
          "discount_xof"?: number;
          "total_xof"?: number;
          "deposit_paid_xof"?: number;
          "remaining_balance_xof"?: number | null;
          "payment_method"?: string | null;
          "status"?: string;
          "received_at"?: string;
          "promised_at"?: string;
          "ready_at"?: string | null;
          "delivered_at"?: string | null;
          "notes"?: string | null;
          "is_late"?: boolean;
          "is_urgent"?: boolean;
          "rack_location_snapshot"?: string | null;
          "storage_location_id"?: string | null;
          "storage_location_code_snapshot"?: string | null;
          "storage_location_label_snapshot"?: string | null;
          "storage_package_count"?: number | null;
          "storage_notes"?: string | null;
          "stored_at"?: string | null;
          "machine_assigned"?: string | null;
          "assignee_name_snapshot"?: string | null;
          "progress_percent"?: number | null;
          "legacy_sms_sent"?: boolean;
          "origin"?: string;
          "fulfillment_method"?: string;
          "collection_address_snapshot"?: string | null;
          "collection_address_details_snapshot"?: string | null;
          "collection_date"?: string | null;
          "collection_time_slot"?: string | null;
          "delivery_address_snapshot"?: string | null;
          "delivery_address_details_snapshot"?: string | null;
          "delivery_date"?: string | null;
          "delivery_time_slot"?: string | null;
          "created_by"?: string | null;
          "created_at"?: string;
          "updated_at"?: string;
          "idempotency_key"?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "orders_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "orders_organization_id_customer_id_fkey";
            columns: ["organization_id","customer_id"];
            isOneToOne: false;
            referencedRelation: "customers";
            referencedColumns: ["organization_id","id"];
          },
          {
            foreignKeyName: "orders_organization_id_shop_id_fkey";
            columns: ["organization_id","shop_id"];
            isOneToOne: false;
            referencedRelation: "shops";
            referencedColumns: ["organization_id","id"];
          },
          {
            foreignKeyName: "orders_shop_id_storage_location_id_fkey";
            columns: ["shop_id","storage_location_id"];
            isOneToOne: false;
            referencedRelation: "storage_locations";
            referencedColumns: ["shop_id","id"];
          }
        ];
      };
      "organizations": {
        Row: {
          "id": string;
          "name": string;
          "slug": string;
          "status": string;
          "country_code": string;
          "default_currency": string;
          "created_by": string | null;
          "created_at": string;
          "updated_at": string;
        };
        Insert: {
          "id"?: string;
          "name": string;
          "slug": string;
          "status"?: string;
          "country_code"?: string;
          "default_currency"?: string;
          "created_by"?: string | null;
          "created_at"?: string;
          "updated_at"?: string;
        };
        Update: {
          "id"?: string;
          "name"?: string;
          "slug"?: string;
          "status"?: string;
          "country_code"?: string;
          "default_currency"?: string;
          "created_by"?: string | null;
          "created_at"?: string;
          "updated_at"?: string;
        };
        Relationships: [
          {
            foreignKeyName: "organizations_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["user_id"];
          }
        ];
      };
      "payments": {
        Row: {
          "id": string;
          "organization_id": string;
          "shop_id": string;
          "order_id": string;
          "kind": string;
          "status": string;
          "amount_xof": number;
          "currency": string;
          "method": string;
          "provider": string;
          "external_reference": string | null;
          "idempotency_key": string;
          "reverses_payment_id": string | null;
          "recorded_by": string | null;
          "confirmed_at": string | null;
          "metadata": Json;
          "created_at": string;
          "updated_at": string;
        };
        Insert: {
          "id"?: string;
          "organization_id": string;
          "shop_id": string;
          "order_id": string;
          "kind": string;
          "status"?: string;
          "amount_xof": number;
          "currency"?: string;
          "method": string;
          "provider": string;
          "external_reference"?: string | null;
          "idempotency_key": string;
          "reverses_payment_id"?: string | null;
          "recorded_by"?: string | null;
          "confirmed_at"?: string | null;
          "metadata"?: Json;
          "created_at"?: string;
          "updated_at"?: string;
        };
        Update: {
          "id"?: string;
          "organization_id"?: string;
          "shop_id"?: string;
          "order_id"?: string;
          "kind"?: string;
          "status"?: string;
          "amount_xof"?: number;
          "currency"?: string;
          "method"?: string;
          "provider"?: string;
          "external_reference"?: string | null;
          "idempotency_key"?: string;
          "reverses_payment_id"?: string | null;
          "recorded_by"?: string | null;
          "confirmed_at"?: string | null;
          "metadata"?: Json;
          "created_at"?: string;
          "updated_at"?: string;
        };
        Relationships: [
          {
            foreignKeyName: "payments_organization_id_shop_id_order_id_fkey";
            columns: ["organization_id","shop_id","order_id"];
            isOneToOne: false;
            referencedRelation: "orders";
            referencedColumns: ["organization_id","shop_id","id"];
          },
          {
            foreignKeyName: "payments_organization_id_shop_id_order_id_reverses_payment_fkey";
            columns: ["organization_id","shop_id","order_id","reverses_payment_id"];
            isOneToOne: false;
            referencedRelation: "payments";
            referencedColumns: ["organization_id","shop_id","order_id","id"];
          },
          {
            foreignKeyName: "payments_recorded_by_fkey";
            columns: ["recorded_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["user_id"];
          }
        ];
      };
      "pickup_intake_lines": {
        Row: {
          "id": string;
          "organization_id": string;
          "shop_id": string;
          "intake_id": string;
          "line_index": number;
          "declared_catalog_item_id": string | null;
          "catalog_item_id": string;
          "declared_name": string | null;
          "name": string;
          "declared_service_label": string | null;
          "service_label": string;
          "declared_quantity": number | null;
          "received_quantity": number;
          "unit_price_xof": number | null;
          "subtotal_xof": number | null;
          "price_certain": boolean;
          "discrepancy_type": string;
          "note": string | null;
          "created_at": string;
        };
        Insert: {
          "id"?: string;
          "organization_id": string;
          "shop_id": string;
          "intake_id": string;
          "line_index": number;
          "declared_catalog_item_id"?: string | null;
          "catalog_item_id": string;
          "declared_name"?: string | null;
          "name": string;
          "declared_service_label"?: string | null;
          "service_label": string;
          "declared_quantity"?: number | null;
          "received_quantity": number;
          "unit_price_xof"?: number | null;
          "subtotal_xof"?: number | null;
          "price_certain"?: boolean;
          "discrepancy_type"?: string;
          "note"?: string | null;
          "created_at"?: string;
        };
        Update: {
          "id"?: string;
          "organization_id"?: string;
          "shop_id"?: string;
          "intake_id"?: string;
          "line_index"?: number;
          "declared_catalog_item_id"?: string | null;
          "catalog_item_id"?: string;
          "declared_name"?: string | null;
          "name"?: string;
          "declared_service_label"?: string | null;
          "service_label"?: string;
          "declared_quantity"?: number | null;
          "received_quantity"?: number;
          "unit_price_xof"?: number | null;
          "subtotal_xof"?: number | null;
          "price_certain"?: boolean;
          "discrepancy_type"?: string;
          "note"?: string | null;
          "created_at"?: string;
        };
        Relationships: [
          {
            foreignKeyName: "pickup_intake_lines_catalog_item_id_fkey";
            columns: ["catalog_item_id"];
            isOneToOne: false;
            referencedRelation: "service_catalog_items";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "pickup_intake_lines_intake_id_fkey";
            columns: ["intake_id"];
            isOneToOne: false;
            referencedRelation: "pickup_intakes";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "pickup_intake_lines_organization_id_shop_id_fkey";
            columns: ["organization_id","shop_id"];
            isOneToOne: false;
            referencedRelation: "shops";
            referencedColumns: ["organization_id","id"];
          }
        ];
      };
      "pickup_intakes": {
        Row: {
          "id": string;
          "organization_id": string;
          "shop_id": string;
          "task_id": string;
          "collected_bags": number | null;
          "counted_bags": number;
          "anomaly_note": string | null;
          "received_by": string;
          "received_at": string;
          "status": string;
          "declared_items_snapshot": Json | null;
          "quote_lines": Json | null;
          "quote_total_xof": number | null;
          "quote_approved_by": string | null;
          "quote_approved_at": string | null;
          "order_id": string | null;
          "converted_at": string | null;
          "updated_at": string;
        };
        Insert: {
          "id"?: string;
          "organization_id": string;
          "shop_id": string;
          "task_id": string;
          "collected_bags"?: number | null;
          "counted_bags": number;
          "anomaly_note"?: string | null;
          "received_by": string;
          "received_at"?: string;
          "status"?: string;
          "declared_items_snapshot"?: Json | null;
          "quote_lines"?: Json | null;
          "quote_total_xof"?: number | null;
          "quote_approved_by"?: string | null;
          "quote_approved_at"?: string | null;
          "order_id"?: string | null;
          "converted_at"?: string | null;
          "updated_at"?: string;
        };
        Update: {
          "id"?: string;
          "organization_id"?: string;
          "shop_id"?: string;
          "task_id"?: string;
          "collected_bags"?: number | null;
          "counted_bags"?: number;
          "anomaly_note"?: string | null;
          "received_by"?: string;
          "received_at"?: string;
          "status"?: string;
          "declared_items_snapshot"?: Json | null;
          "quote_lines"?: Json | null;
          "quote_total_xof"?: number | null;
          "quote_approved_by"?: string | null;
          "quote_approved_at"?: string | null;
          "order_id"?: string | null;
          "converted_at"?: string | null;
          "updated_at"?: string;
        };
        Relationships: [
          {
            foreignKeyName: "pickup_intakes_order_fk";
            columns: ["organization_id","shop_id","order_id"];
            isOneToOne: false;
            referencedRelation: "orders";
            referencedColumns: ["organization_id","shop_id","id"];
          },
          {
            foreignKeyName: "pickup_intakes_organization_id_shop_id_fkey";
            columns: ["organization_id","shop_id"];
            isOneToOne: false;
            referencedRelation: "shops";
            referencedColumns: ["organization_id","id"];
          },
          {
            foreignKeyName: "pickup_intakes_quote_approved_by_fkey";
            columns: ["quote_approved_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "pickup_intakes_task_id_fkey";
            columns: ["task_id"];
            isOneToOne: true;
            referencedRelation: "logistics_tasks";
            referencedColumns: ["id"];
          }
        ];
      };
      "pickup_requests": {
        Row: {
          "id": string;
          "organization_id": string;
          "shop_id": string;
          "customer_id": string | null;
          "requester_user_id": string | null;
          "contact_name": string;
          "contact_phone_display": string;
          "contact_phone_e164": string | null;
          "address": string;
          "address_details": string | null;
          "requested_date": string;
          "requested_time_slot": string;
          "estimated_bags": number | null;
          "instructions": string | null;
          "status": string;
          "staff_notes": string | null;
          "converted_task_id": string | null;
          "source": string;
          "idempotency_key": string | null;
          "created_at": string;
          "updated_at": string;
          "location_latitude": number | null;
          "location_longitude": number | null;
          "location_accuracy_m": number | null;
          "location_source": string | null;
          "location_recorded_at": string | null;
          "declared_order_id": string | null;
          "declared_total_xof": number | null;
          "declared_ticket_label": string | null;
          "declared_lines_count": number | null;
          "declared_items": Json | null;
          "declared_estimate": Json | null;
          "converted_order_id": string | null;
        };
        Insert: {
          "id"?: string;
          "organization_id": string;
          "shop_id": string;
          "customer_id"?: string | null;
          "requester_user_id"?: string | null;
          "contact_name": string;
          "contact_phone_display": string;
          "contact_phone_e164"?: string | null;
          "address": string;
          "address_details"?: string | null;
          "requested_date": string;
          "requested_time_slot": string;
          "estimated_bags"?: number | null;
          "instructions"?: string | null;
          "status"?: string;
          "staff_notes"?: string | null;
          "converted_task_id"?: string | null;
          "source"?: string;
          "idempotency_key"?: string | null;
          "created_at"?: string;
          "updated_at"?: string;
          "location_latitude"?: number | null;
          "location_longitude"?: number | null;
          "location_accuracy_m"?: number | null;
          "location_source"?: string | null;
          "location_recorded_at"?: string | null;
          "declared_order_id"?: string | null;
          "declared_total_xof"?: number | null;
          "declared_ticket_label"?: string | null;
          "declared_lines_count"?: number | null;
          "declared_items"?: Json | null;
          "declared_estimate"?: Json | null;
          "converted_order_id"?: string | null;
        };
        Update: {
          "id"?: string;
          "organization_id"?: string;
          "shop_id"?: string;
          "customer_id"?: string | null;
          "requester_user_id"?: string | null;
          "contact_name"?: string;
          "contact_phone_display"?: string;
          "contact_phone_e164"?: string | null;
          "address"?: string;
          "address_details"?: string | null;
          "requested_date"?: string;
          "requested_time_slot"?: string;
          "estimated_bags"?: number | null;
          "instructions"?: string | null;
          "status"?: string;
          "staff_notes"?: string | null;
          "converted_task_id"?: string | null;
          "source"?: string;
          "idempotency_key"?: string | null;
          "created_at"?: string;
          "updated_at"?: string;
          "location_latitude"?: number | null;
          "location_longitude"?: number | null;
          "location_accuracy_m"?: number | null;
          "location_source"?: string | null;
          "location_recorded_at"?: string | null;
          "declared_order_id"?: string | null;
          "declared_total_xof"?: number | null;
          "declared_ticket_label"?: string | null;
          "declared_lines_count"?: number | null;
          "declared_items"?: Json | null;
          "declared_estimate"?: Json | null;
          "converted_order_id"?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "pickup_requests_converted_order_fk";
            columns: ["organization_id","shop_id","customer_id","converted_order_id"];
            isOneToOne: false;
            referencedRelation: "orders";
            referencedColumns: ["organization_id","shop_id","customer_id","id"];
          },
          {
            foreignKeyName: "pickup_requests_declared_order_id_fkey";
            columns: ["declared_order_id"];
            isOneToOne: false;
            referencedRelation: "orders";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "pickup_requests_organization_id_customer_id_fkey";
            columns: ["organization_id","customer_id"];
            isOneToOne: false;
            referencedRelation: "customers";
            referencedColumns: ["organization_id","id"];
          },
          {
            foreignKeyName: "pickup_requests_organization_id_shop_id_customer_id_conver_fkey";
            columns: ["organization_id","shop_id","customer_id","converted_task_id"];
            isOneToOne: false;
            referencedRelation: "logistics_tasks";
            referencedColumns: ["organization_id","shop_id","customer_id","id"];
          },
          {
            foreignKeyName: "pickup_requests_organization_id_shop_id_fkey";
            columns: ["organization_id","shop_id"];
            isOneToOne: false;
            referencedRelation: "shops";
            referencedColumns: ["organization_id","id"];
          },
          {
            foreignKeyName: "pickup_requests_requester_user_id_fkey";
            columns: ["requester_user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["user_id"];
          }
        ];
      };
      "platform_admins": {
        Row: {
          "user_id": string;
          "is_active": boolean;
          "note": string | null;
          "created_at": string;
          "created_by": string | null;
        };
        Insert: {
          "user_id": string;
          "is_active"?: boolean;
          "note"?: string | null;
          "created_at"?: string;
          "created_by"?: string | null;
        };
        Update: {
          "user_id"?: string;
          "is_active"?: boolean;
          "note"?: string | null;
          "created_at"?: string;
          "created_by"?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "platform_admins_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "platform_admins_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: true;
            referencedRelation: "profiles";
            referencedColumns: ["user_id"];
          }
        ];
      };
      "platform_automation_runs": {
        Row: {
          "id": string;
          "actor_user_id": string | null;
          "summary": Json;
          "created_at": string;
        };
        Insert: {
          "id"?: string;
          "actor_user_id"?: string | null;
          "summary"?: Json;
          "created_at"?: string;
        };
        Update: {
          "id"?: string;
          "actor_user_id"?: string | null;
          "summary"?: Json;
          "created_at"?: string;
        };
        Relationships: [
          {
            foreignKeyName: "platform_automation_runs_actor_user_id_fkey";
            columns: ["actor_user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["user_id"];
          }
        ];
      };
      "platform_campaigns": {
        Row: {
          "id": string;
          "title": string;
          "body": string;
          "tone": string;
          "audience_type": string;
          "audience_value": string | null;
          "channels": string[];
          "status": string;
          "starts_at": string | null;
          "ends_at": string | null;
          "maintenance": boolean;
          "created_by": string | null;
          "created_at": string;
          "updated_at": string;
        };
        Insert: {
          "id"?: string;
          "title": string;
          "body": string;
          "tone"?: string;
          "audience_type"?: string;
          "audience_value"?: string | null;
          "channels"?: string[];
          "status"?: string;
          "starts_at"?: string | null;
          "ends_at"?: string | null;
          "maintenance"?: boolean;
          "created_by"?: string | null;
          "created_at"?: string;
          "updated_at"?: string;
        };
        Update: {
          "id"?: string;
          "title"?: string;
          "body"?: string;
          "tone"?: string;
          "audience_type"?: string;
          "audience_value"?: string | null;
          "channels"?: string[];
          "status"?: string;
          "starts_at"?: string | null;
          "ends_at"?: string | null;
          "maintenance"?: boolean;
          "created_by"?: string | null;
          "created_at"?: string;
          "updated_at"?: string;
        };
        Relationships: [
          {
            foreignKeyName: "platform_campaigns_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["user_id"];
          }
        ];
      };
      "platform_config": {
        Row: {
          "id": number;
          "registrations_open": boolean;
          "support_message": string;
          "support_message_tone": string;
          "updated_by": string | null;
          "updated_at": string;
        };
        Insert: {
          "id"?: number;
          "registrations_open"?: boolean;
          "support_message"?: string;
          "support_message_tone"?: string;
          "updated_by"?: string | null;
          "updated_at"?: string;
        };
        Update: {
          "id"?: number;
          "registrations_open"?: boolean;
          "support_message"?: string;
          "support_message_tone"?: string;
          "updated_by"?: string | null;
          "updated_at"?: string;
        };
        Relationships: [
          {
            foreignKeyName: "platform_config_updated_by_fkey";
            columns: ["updated_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["user_id"];
          }
        ];
      };
      "platform_credit_notes": {
        Row: {
          "id": string;
          "organization_id": string;
          "invoice_id": string;
          "credit_number": string;
          "amount_xof": number;
          "reason": string;
          "created_by": string | null;
          "created_at": string;
        };
        Insert: {
          "id"?: string;
          "organization_id": string;
          "invoice_id": string;
          "credit_number"?: string;
          "amount_xof": number;
          "reason": string;
          "created_by"?: string | null;
          "created_at"?: string;
        };
        Update: {
          "id"?: string;
          "organization_id"?: string;
          "invoice_id"?: string;
          "credit_number"?: string;
          "amount_xof"?: number;
          "reason"?: string;
          "created_by"?: string | null;
          "created_at"?: string;
        };
        Relationships: [
          {
            foreignKeyName: "platform_credit_notes_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "platform_credit_notes_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "platform_credit_notes_organization_id_invoice_id_fkey";
            columns: ["organization_id","invoice_id"];
            isOneToOne: false;
            referencedRelation: "platform_invoices";
            referencedColumns: ["organization_id","id"];
          }
        ];
      };
      "platform_health_checks": {
        Row: {
          "id": string;
          "component": string;
          "status": string;
          "details": Json;
          "checked_at": string;
        };
        Insert: {
          "id"?: string;
          "component": string;
          "status": string;
          "details"?: Json;
          "checked_at"?: string;
        };
        Update: {
          "id"?: string;
          "component"?: string;
          "status"?: string;
          "details"?: Json;
          "checked_at"?: string;
        };
        Relationships: [];
      };
      "platform_invoices": {
        Row: {
          "id": string;
          "organization_id": string;
          "shop_id": string;
          "invoice_number": string;
          "status": string;
          "currency": string;
          "period_start": string;
          "period_end": string;
          "due_on": string;
          "subtotal_xof": number;
          "discount_xof": number;
          "total_xof": number | null;
          "promo_code": string | null;
          "note": string;
          "created_by": string | null;
          "created_at": string;
          "updated_at": string;
        };
        Insert: {
          "id"?: string;
          "organization_id": string;
          "shop_id": string;
          "invoice_number"?: string;
          "status"?: string;
          "currency"?: string;
          "period_start": string;
          "period_end": string;
          "due_on": string;
          "subtotal_xof": number;
          "discount_xof"?: number;
          "total_xof"?: number | null;
          "promo_code"?: string | null;
          "note"?: string;
          "created_by"?: string | null;
          "created_at"?: string;
          "updated_at"?: string;
        };
        Update: {
          "id"?: string;
          "organization_id"?: string;
          "shop_id"?: string;
          "invoice_number"?: string;
          "status"?: string;
          "currency"?: string;
          "period_start"?: string;
          "period_end"?: string;
          "due_on"?: string;
          "subtotal_xof"?: number;
          "discount_xof"?: number;
          "total_xof"?: number | null;
          "promo_code"?: string | null;
          "note"?: string;
          "created_by"?: string | null;
          "created_at"?: string;
          "updated_at"?: string;
        };
        Relationships: [
          {
            foreignKeyName: "platform_invoices_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "platform_invoices_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "platform_invoices_organization_id_shop_id_fkey";
            columns: ["organization_id","shop_id"];
            isOneToOne: false;
            referencedRelation: "shops";
            referencedColumns: ["organization_id","id"];
          },
          {
            foreignKeyName: "platform_invoices_promo_code_fkey";
            columns: ["promo_code"];
            isOneToOne: false;
            referencedRelation: "platform_promo_codes";
            referencedColumns: ["code"];
          }
        ];
      };
      "platform_notifications": {
        Row: {
          "id": string;
          "kind": string;
          "severity": string;
          "title": string;
          "body": string;
          "organization_id": string | null;
          "resource_type": string | null;
          "resource_id": string | null;
          "dedupe_key": string | null;
          "read_at": string | null;
          "created_at": string;
        };
        Insert: {
          "id"?: string;
          "kind": string;
          "severity"?: string;
          "title": string;
          "body"?: string;
          "organization_id"?: string | null;
          "resource_type"?: string | null;
          "resource_id"?: string | null;
          "dedupe_key"?: string | null;
          "read_at"?: string | null;
          "created_at"?: string;
        };
        Update: {
          "id"?: string;
          "kind"?: string;
          "severity"?: string;
          "title"?: string;
          "body"?: string;
          "organization_id"?: string | null;
          "resource_type"?: string | null;
          "resource_id"?: string | null;
          "dedupe_key"?: string | null;
          "read_at"?: string | null;
          "created_at"?: string;
        };
        Relationships: [
          {
            foreignKeyName: "platform_notifications_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          }
        ];
      };
      "platform_outbound_messages": {
        Row: {
          "id": string;
          "campaign_id": string | null;
          "organization_id": string | null;
          "recipient": string;
          "channel": string;
          "subject": string;
          "body": string;
          "status": string;
          "provider": string | null;
          "provider_reference": string | null;
          "error": string | null;
          "scheduled_for": string;
          "created_at": string;
        };
        Insert: {
          "id"?: string;
          "campaign_id"?: string | null;
          "organization_id"?: string | null;
          "recipient": string;
          "channel": string;
          "subject"?: string;
          "body": string;
          "status"?: string;
          "provider"?: string | null;
          "provider_reference"?: string | null;
          "error"?: string | null;
          "scheduled_for"?: string;
          "created_at"?: string;
        };
        Update: {
          "id"?: string;
          "campaign_id"?: string | null;
          "organization_id"?: string | null;
          "recipient"?: string;
          "channel"?: string;
          "subject"?: string;
          "body"?: string;
          "status"?: string;
          "provider"?: string | null;
          "provider_reference"?: string | null;
          "error"?: string | null;
          "scheduled_for"?: string;
          "created_at"?: string;
        };
        Relationships: [
          {
            foreignKeyName: "platform_outbound_messages_campaign_id_fkey";
            columns: ["campaign_id"];
            isOneToOne: false;
            referencedRelation: "platform_campaigns";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "platform_outbound_messages_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          }
        ];
      };
      "platform_payments": {
        Row: {
          "id": string;
          "organization_id": string;
          "invoice_id": string;
          "amount_xof": number;
          "method": string;
          "status": string;
          "reference": string;
          "paid_at": string;
          "note": string;
          "created_by": string | null;
          "created_at": string;
        };
        Insert: {
          "id"?: string;
          "organization_id": string;
          "invoice_id": string;
          "amount_xof": number;
          "method": string;
          "status": string;
          "reference"?: string;
          "paid_at"?: string;
          "note"?: string;
          "created_by"?: string | null;
          "created_at"?: string;
        };
        Update: {
          "id"?: string;
          "organization_id"?: string;
          "invoice_id"?: string;
          "amount_xof"?: number;
          "method"?: string;
          "status"?: string;
          "reference"?: string;
          "paid_at"?: string;
          "note"?: string;
          "created_by"?: string | null;
          "created_at"?: string;
        };
        Relationships: [
          {
            foreignKeyName: "platform_payments_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "platform_payments_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "platform_payments_organization_id_invoice_id_fkey";
            columns: ["organization_id","invoice_id"];
            isOneToOne: false;
            referencedRelation: "platform_invoices";
            referencedColumns: ["organization_id","id"];
          }
        ];
      };
      "platform_plan_offers": {
        Row: {
          "plan": string;
          "monthly_price_xof": number;
          "max_shops": number | null;
          "max_users": number | null;
          "max_orders_month": number | null;
          "max_storage": number | null;
          "modules": string[];
          "trial_days": number;
          "active": boolean;
          "updated_at": string;
        };
        Insert: {
          "plan": string;
          "monthly_price_xof": number;
          "max_shops"?: number | null;
          "max_users"?: number | null;
          "max_orders_month"?: number | null;
          "max_storage"?: number | null;
          "modules"?: string[];
          "trial_days"?: number;
          "active"?: boolean;
          "updated_at"?: string;
        };
        Update: {
          "plan"?: string;
          "monthly_price_xof"?: number;
          "max_shops"?: number | null;
          "max_users"?: number | null;
          "max_orders_month"?: number | null;
          "max_storage"?: number | null;
          "modules"?: string[];
          "trial_days"?: number;
          "active"?: boolean;
          "updated_at"?: string;
        };
        Relationships: [];
      };
      "platform_promo_codes": {
        Row: {
          "code": string;
          "discount_type": string;
          "value": number;
          "active": boolean;
          "starts_on": string | null;
          "ends_on": string | null;
          "max_uses": number | null;
          "created_at": string;
        };
        Insert: {
          "code": string;
          "discount_type": string;
          "value": number;
          "active"?: boolean;
          "starts_on"?: string | null;
          "ends_on"?: string | null;
          "max_uses"?: number | null;
          "created_at"?: string;
        };
        Update: {
          "code"?: string;
          "discount_type"?: string;
          "value"?: number;
          "active"?: boolean;
          "starts_on"?: string | null;
          "ends_on"?: string | null;
          "max_uses"?: number | null;
          "created_at"?: string;
        };
        Relationships: [];
      };
      "platform_security_events": {
        Row: {
          "id": string;
          "user_id": string;
          "session_id": string | null;
          "event_type": string;
          "ip": string | null;
          "user_agent": string | null;
          "created_at": string;
        };
        Insert: {
          "id"?: string;
          "user_id": string;
          "session_id"?: string | null;
          "event_type": string;
          "ip"?: string | null;
          "user_agent"?: string | null;
          "created_at"?: string;
        };
        Update: {
          "id"?: string;
          "user_id"?: string;
          "session_id"?: string | null;
          "event_type"?: string;
          "ip"?: string | null;
          "user_agent"?: string | null;
          "created_at"?: string;
        };
        Relationships: [
          {
            foreignKeyName: "platform_security_events_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["user_id"];
          }
        ];
      };
      "platform_subscription_terms": {
        Row: {
          "shop_id": string;
          "custom_monthly_price_xof": number | null;
          "auto_renew": boolean;
          "auto_lock": boolean;
          "grace_days": number;
          "trial_ends_on": string | null;
          "scheduled_plan": string | null;
          "scheduled_change_on": string | null;
          "cancelled_at": string | null;
          "created_at": string;
          "updated_at": string;
        };
        Insert: {
          "shop_id": string;
          "custom_monthly_price_xof"?: number | null;
          "auto_renew"?: boolean;
          "auto_lock"?: boolean;
          "grace_days"?: number;
          "trial_ends_on"?: string | null;
          "scheduled_plan"?: string | null;
          "scheduled_change_on"?: string | null;
          "cancelled_at"?: string | null;
          "created_at"?: string;
          "updated_at"?: string;
        };
        Update: {
          "shop_id"?: string;
          "custom_monthly_price_xof"?: number | null;
          "auto_renew"?: boolean;
          "auto_lock"?: boolean;
          "grace_days"?: number;
          "trial_ends_on"?: string | null;
          "scheduled_plan"?: string | null;
          "scheduled_change_on"?: string | null;
          "cancelled_at"?: string | null;
          "created_at"?: string;
          "updated_at"?: string;
        };
        Relationships: [
          {
            foreignKeyName: "platform_subscription_terms_shop_id_fkey";
            columns: ["shop_id"];
            isOneToOne: true;
            referencedRelation: "shop_subscriptions";
            referencedColumns: ["shop_id"];
          }
        ];
      };
      "platform_support_notes": {
        Row: {
          "id": string;
          "organization_id": string;
          "shop_id": string | null;
          "author_user_id": string | null;
          "category": string;
          "note": string;
          "created_at": string;
        };
        Insert: {
          "id"?: string;
          "organization_id": string;
          "shop_id"?: string | null;
          "author_user_id"?: string | null;
          "category": string;
          "note": string;
          "created_at"?: string;
        };
        Update: {
          "id"?: string;
          "organization_id"?: string;
          "shop_id"?: string | null;
          "author_user_id"?: string | null;
          "category"?: string;
          "note"?: string;
          "created_at"?: string;
        };
        Relationships: [
          {
            foreignKeyName: "platform_support_notes_author_user_id_fkey";
            columns: ["author_user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "platform_support_notes_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "platform_support_notes_organization_id_shop_id_fkey";
            columns: ["organization_id","shop_id"];
            isOneToOne: false;
            referencedRelation: "shops";
            referencedColumns: ["organization_id","id"];
          }
        ];
      };
      "platform_support_ticket_messages": {
        Row: {
          "id": string;
          "organization_id": string;
          "ticket_id": string;
          "author_user_id": string | null;
          "author_type": string;
          "body": string;
          "internal": boolean;
          "attachments": Json;
          "created_at": string;
        };
        Insert: {
          "id"?: string;
          "organization_id": string;
          "ticket_id": string;
          "author_user_id"?: string | null;
          "author_type": string;
          "body": string;
          "internal"?: boolean;
          "attachments"?: Json;
          "created_at"?: string;
        };
        Update: {
          "id"?: string;
          "organization_id"?: string;
          "ticket_id"?: string;
          "author_user_id"?: string | null;
          "author_type"?: string;
          "body"?: string;
          "internal"?: boolean;
          "attachments"?: Json;
          "created_at"?: string;
        };
        Relationships: [
          {
            foreignKeyName: "platform_support_ticket_messages_author_user_id_fkey";
            columns: ["author_user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "platform_support_ticket_messages_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "platform_support_ticket_messages_organization_id_ticket_id_fkey";
            columns: ["organization_id","ticket_id"];
            isOneToOne: false;
            referencedRelation: "platform_support_tickets";
            referencedColumns: ["organization_id","id"];
          }
        ];
      };
      "platform_support_tickets": {
        Row: {
          "id": string;
          "organization_id": string;
          "shop_id": string | null;
          "ticket_number": string;
          "requester_user_id": string | null;
          "subject": string;
          "status": string;
          "priority": string;
          "created_at": string;
          "updated_at": string;
          "resolved_at": string | null;
        };
        Insert: {
          "id"?: string;
          "organization_id": string;
          "shop_id"?: string | null;
          "ticket_number"?: string;
          "requester_user_id"?: string | null;
          "subject": string;
          "status"?: string;
          "priority"?: string;
          "created_at"?: string;
          "updated_at"?: string;
          "resolved_at"?: string | null;
        };
        Update: {
          "id"?: string;
          "organization_id"?: string;
          "shop_id"?: string | null;
          "ticket_number"?: string;
          "requester_user_id"?: string | null;
          "subject"?: string;
          "status"?: string;
          "priority"?: string;
          "created_at"?: string;
          "updated_at"?: string;
          "resolved_at"?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "platform_support_tickets_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "platform_support_tickets_organization_id_shop_id_fkey";
            columns: ["organization_id","shop_id"];
            isOneToOne: false;
            referencedRelation: "shops";
            referencedColumns: ["organization_id","id"];
          },
          {
            foreignKeyName: "platform_support_tickets_requester_user_id_fkey";
            columns: ["requester_user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["user_id"];
          }
        ];
      };
      "products": {
        Row: {
          "id": string;
          "organization_id": string;
          "shop_id": string;
          "legacy_id": string | null;
          "name": string;
          "reference": string;
          "category": string;
          "unit": string;
          "current_quantity": number;
          "alert_threshold": number;
          "unit_cost_xof": number | null;
          "supplier": string | null;
          "description": string | null;
          "is_active": boolean;
          "created_at": string;
          "updated_at": string;
        };
        Insert: {
          "id"?: string;
          "organization_id": string;
          "shop_id": string;
          "legacy_id"?: string | null;
          "name": string;
          "reference": string;
          "category": string;
          "unit": string;
          "current_quantity"?: number;
          "alert_threshold"?: number;
          "unit_cost_xof"?: number | null;
          "supplier"?: string | null;
          "description"?: string | null;
          "is_active"?: boolean;
          "created_at"?: string;
          "updated_at"?: string;
        };
        Update: {
          "id"?: string;
          "organization_id"?: string;
          "shop_id"?: string;
          "legacy_id"?: string | null;
          "name"?: string;
          "reference"?: string;
          "category"?: string;
          "unit"?: string;
          "current_quantity"?: number;
          "alert_threshold"?: number;
          "unit_cost_xof"?: number | null;
          "supplier"?: string | null;
          "description"?: string | null;
          "is_active"?: boolean;
          "created_at"?: string;
          "updated_at"?: string;
        };
        Relationships: [
          {
            foreignKeyName: "products_organization_id_shop_id_fkey";
            columns: ["organization_id","shop_id"];
            isOneToOne: false;
            referencedRelation: "shops";
            referencedColumns: ["organization_id","id"];
          }
        ];
      };
      "profiles": {
        Row: {
          "user_id": string;
          "display_name": string | null;
          "phone_e164": string | null;
          "locale": string;
          "time_zone": string;
          "created_at": string;
          "updated_at": string;
        };
        Insert: {
          "user_id": string;
          "display_name"?: string | null;
          "phone_e164"?: string | null;
          "locale"?: string;
          "time_zone"?: string;
          "created_at"?: string;
          "updated_at"?: string;
        };
        Update: {
          "user_id"?: string;
          "display_name"?: string | null;
          "phone_e164"?: string | null;
          "locale"?: string;
          "time_zone"?: string;
          "created_at"?: string;
          "updated_at"?: string;
        };
        Relationships: [];
      };
      "provider_webhook_events": {
        Row: {
          "id": string;
          "organization_id": string | null;
          "shop_id": string | null;
          "provider": string;
          "external_event_id": string;
          "event_type": string | null;
          "signature_valid": boolean | null;
          "payload": Json;
          "processed_at": string | null;
          "processing_error": string | null;
          "received_at": string;
        };
        Insert: {
          "id"?: string;
          "organization_id"?: string | null;
          "shop_id"?: string | null;
          "provider": string;
          "external_event_id": string;
          "event_type"?: string | null;
          "signature_valid"?: boolean | null;
          "payload": Json;
          "processed_at"?: string | null;
          "processing_error"?: string | null;
          "received_at"?: string;
        };
        Update: {
          "id"?: string;
          "organization_id"?: string | null;
          "shop_id"?: string | null;
          "provider"?: string;
          "external_event_id"?: string;
          "event_type"?: string | null;
          "signature_valid"?: boolean | null;
          "payload"?: Json;
          "processed_at"?: string | null;
          "processing_error"?: string | null;
          "received_at"?: string;
        };
        Relationships: [
          {
            foreignKeyName: "provider_webhook_events_organization_id_shop_id_fkey";
            columns: ["organization_id","shop_id"];
            isOneToOne: false;
            referencedRelation: "shops";
            referencedColumns: ["organization_id","id"];
          }
        ];
      };
      "push_subscriptions": {
        Row: {
          "id": string;
          "user_id": string;
          "endpoint": string;
          "subscription_keys": Json;
          "user_agent": string | null;
          "device_label": string | null;
          "is_revoked": boolean;
          "last_seen_at": string | null;
          "created_at": string;
          "updated_at": string;
        };
        Insert: {
          "id"?: string;
          "user_id": string;
          "endpoint": string;
          "subscription_keys": Json;
          "user_agent"?: string | null;
          "device_label"?: string | null;
          "is_revoked"?: boolean;
          "last_seen_at"?: string | null;
          "created_at"?: string;
          "updated_at"?: string;
        };
        Update: {
          "id"?: string;
          "user_id"?: string;
          "endpoint"?: string;
          "subscription_keys"?: Json;
          "user_agent"?: string | null;
          "device_label"?: string | null;
          "is_revoked"?: boolean;
          "last_seen_at"?: string | null;
          "created_at"?: string;
          "updated_at"?: string;
        };
        Relationships: [
          {
            foreignKeyName: "push_subscriptions_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["user_id"];
          }
        ];
      };
      "quick_replies": {
        Row: {
          "id": string;
          "organization_id": string;
          "shop_id": string;
          "title": string;
          "body": string;
          "is_active": boolean;
          "sort_order": number;
          "created_at": string;
          "updated_at": string;
        };
        Insert: {
          "id"?: string;
          "organization_id": string;
          "shop_id": string;
          "title": string;
          "body": string;
          "is_active"?: boolean;
          "sort_order"?: number;
          "created_at"?: string;
          "updated_at"?: string;
        };
        Update: {
          "id"?: string;
          "organization_id"?: string;
          "shop_id"?: string;
          "title"?: string;
          "body"?: string;
          "is_active"?: boolean;
          "sort_order"?: number;
          "created_at"?: string;
          "updated_at"?: string;
        };
        Relationships: [
          {
            foreignKeyName: "quick_replies_organization_id_shop_id_fkey";
            columns: ["organization_id","shop_id"];
            isOneToOne: false;
            referencedRelation: "shops";
            referencedColumns: ["organization_id","id"];
          }
        ];
      };
      "service_catalog_items": {
        Row: {
          "id": string;
          "organization_id": string;
          "shop_id": string;
          "legacy_key": string | null;
          "name": string;
          "audience_category": string;
          "service_category": string;
          "pricing_type": string;
          "unit_price_xof": number;
          "unit_label": string | null;
          "icon_emoji": string | null;
          "image_url": string | null;
          "description": string | null;
          "is_active": boolean;
          "sort_order": number;
          "created_at": string;
          "updated_at": string;
          "operations": Json | null;
        };
        Insert: {
          "id"?: string;
          "organization_id": string;
          "shop_id": string;
          "legacy_key"?: string | null;
          "name": string;
          "audience_category"?: string;
          "service_category": string;
          "pricing_type": string;
          "unit_price_xof": number;
          "unit_label"?: string | null;
          "icon_emoji"?: string | null;
          "image_url"?: string | null;
          "description"?: string | null;
          "is_active"?: boolean;
          "sort_order"?: number;
          "created_at"?: string;
          "updated_at"?: string;
          "operations"?: Json | null;
        };
        Update: {
          "id"?: string;
          "organization_id"?: string;
          "shop_id"?: string;
          "legacy_key"?: string | null;
          "name"?: string;
          "audience_category"?: string;
          "service_category"?: string;
          "pricing_type"?: string;
          "unit_price_xof"?: number;
          "unit_label"?: string | null;
          "icon_emoji"?: string | null;
          "image_url"?: string | null;
          "description"?: string | null;
          "is_active"?: boolean;
          "sort_order"?: number;
          "created_at"?: string;
          "updated_at"?: string;
          "operations"?: Json | null;
        };
        Relationships: [
          {
            foreignKeyName: "service_catalog_items_organization_id_shop_id_fkey";
            columns: ["organization_id","shop_id"];
            isOneToOne: false;
            referencedRelation: "shops";
            referencedColumns: ["organization_id","id"];
          }
        ];
      };
      "shop_settings": {
        Row: {
          "shop_id": string;
          "organization_id": string;
          "tagline": string;
          "currency": string;
          "enable_sms": boolean;
          "enable_thermal_printer": boolean;
          "pickup_fee_xof": number;
          "delivery_fee_xof": number;
          "storage_assignment_required": boolean;
          "storage_allow_capacity_overflow": boolean;
          "storage_suggestions_enabled": boolean;
          "storage_default_capacity_packages": number;
          "messaging_business_hours": Json;
          "messaging_out_of_hours_message": string | null;
          "show_storage_code_to_customers": boolean;
          "created_at": string;
          "updated_at": string;
          "settings": Json;
          "settings_updated_at": string;
        };
        Insert: {
          "shop_id": string;
          "organization_id": string;
          "tagline"?: string;
          "currency"?: string;
          "enable_sms"?: boolean;
          "enable_thermal_printer"?: boolean;
          "pickup_fee_xof"?: number;
          "delivery_fee_xof"?: number;
          "storage_assignment_required"?: boolean;
          "storage_allow_capacity_overflow"?: boolean;
          "storage_suggestions_enabled"?: boolean;
          "storage_default_capacity_packages"?: number;
          "messaging_business_hours"?: Json;
          "messaging_out_of_hours_message"?: string | null;
          "show_storage_code_to_customers"?: boolean;
          "created_at"?: string;
          "updated_at"?: string;
          "settings"?: Json;
          "settings_updated_at"?: string;
        };
        Update: {
          "shop_id"?: string;
          "organization_id"?: string;
          "tagline"?: string;
          "currency"?: string;
          "enable_sms"?: boolean;
          "enable_thermal_printer"?: boolean;
          "pickup_fee_xof"?: number;
          "delivery_fee_xof"?: number;
          "storage_assignment_required"?: boolean;
          "storage_allow_capacity_overflow"?: boolean;
          "storage_suggestions_enabled"?: boolean;
          "storage_default_capacity_packages"?: number;
          "messaging_business_hours"?: Json;
          "messaging_out_of_hours_message"?: string | null;
          "show_storage_code_to_customers"?: boolean;
          "created_at"?: string;
          "updated_at"?: string;
          "settings"?: Json;
          "settings_updated_at"?: string;
        };
        Relationships: [
          {
            foreignKeyName: "shop_settings_organization_id_shop_id_fkey";
            columns: ["organization_id","shop_id"];
            isOneToOne: false;
            referencedRelation: "shops";
            referencedColumns: ["organization_id","id"];
          }
        ];
      };
      "shop_subscriptions": {
        Row: {
          "shop_id": string;
          "organization_id": string;
          "plan": string;
          "status": string;
          "trial_started_at": string;
          "requested_plan": string | null;
          "requested_at": string | null;
          "renews_on": string | null;
          "created_at": string;
          "updated_at": string;
        };
        Insert: {
          "shop_id": string;
          "organization_id": string;
          "plan"?: string;
          "status"?: string;
          "trial_started_at"?: string;
          "requested_plan"?: string | null;
          "requested_at"?: string | null;
          "renews_on"?: string | null;
          "created_at"?: string;
          "updated_at"?: string;
        };
        Update: {
          "shop_id"?: string;
          "organization_id"?: string;
          "plan"?: string;
          "status"?: string;
          "trial_started_at"?: string;
          "requested_plan"?: string | null;
          "requested_at"?: string | null;
          "renews_on"?: string | null;
          "created_at"?: string;
          "updated_at"?: string;
        };
        Relationships: [
          {
            foreignKeyName: "shop_subscriptions_shop_fk";
            columns: ["organization_id","shop_id"];
            isOneToOne: false;
            referencedRelation: "shops";
            referencedColumns: ["organization_id","id"];
          }
        ];
      };
      "shops": {
        Row: {
          "id": string;
          "organization_id": string;
          "name": string;
          "slug": string;
          "public_slug": string | null;
          "status": string;
          "address": string | null;
          "city": string | null;
          "country_code": string;
          "phone_display": string | null;
          "email": string | null;
          "opening_hours": Json;
          "time_zone": string;
          "created_at": string;
          "updated_at": string;
        };
        Insert: {
          "id"?: string;
          "organization_id": string;
          "name": string;
          "slug": string;
          "public_slug"?: string | null;
          "status"?: string;
          "address"?: string | null;
          "city"?: string | null;
          "country_code"?: string;
          "phone_display"?: string | null;
          "email"?: string | null;
          "opening_hours"?: Json;
          "time_zone"?: string;
          "created_at"?: string;
          "updated_at"?: string;
        };
        Update: {
          "id"?: string;
          "organization_id"?: string;
          "name"?: string;
          "slug"?: string;
          "public_slug"?: string | null;
          "status"?: string;
          "address"?: string | null;
          "city"?: string | null;
          "country_code"?: string;
          "phone_display"?: string | null;
          "email"?: string | null;
          "opening_hours"?: Json;
          "time_zone"?: string;
          "created_at"?: string;
          "updated_at"?: string;
        };
        Relationships: [
          {
            foreignKeyName: "shops_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          }
        ];
      };
      "stock_movements": {
        Row: {
          "id": string;
          "organization_id": string;
          "shop_id": string;
          "product_id": string;
          "legacy_id": string | null;
          "movement_type": string;
          "quantity_input": number;
          "quantity_delta": number | null;
          "quantity_before": number | null;
          "quantity_after": number | null;
          "business_date": string;
          "reason": string;
          "unit_cost_xof": number | null;
          "note": string | null;
          "created_by": string | null;
          "created_at": string;
        };
        Insert: {
          "id"?: string;
          "organization_id": string;
          "shop_id": string;
          "product_id": string;
          "legacy_id"?: string | null;
          "movement_type": string;
          "quantity_input": number;
          "quantity_delta"?: number | null;
          "quantity_before"?: number | null;
          "quantity_after"?: number | null;
          "business_date": string;
          "reason": string;
          "unit_cost_xof"?: number | null;
          "note"?: string | null;
          "created_by"?: string | null;
          "created_at"?: string;
        };
        Update: {
          "id"?: string;
          "organization_id"?: string;
          "shop_id"?: string;
          "product_id"?: string;
          "legacy_id"?: string | null;
          "movement_type"?: string;
          "quantity_input"?: number;
          "quantity_delta"?: number | null;
          "quantity_before"?: number | null;
          "quantity_after"?: number | null;
          "business_date"?: string;
          "reason"?: string;
          "unit_cost_xof"?: number | null;
          "note"?: string | null;
          "created_by"?: string | null;
          "created_at"?: string;
        };
        Relationships: [
          {
            foreignKeyName: "stock_movements_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "stock_movements_organization_id_shop_id_product_id_fkey";
            columns: ["organization_id","shop_id","product_id"];
            isOneToOne: false;
            referencedRelation: "products";
            referencedColumns: ["organization_id","shop_id","id"];
          }
        ];
      };
      "storage_locations": {
        Row: {
          "id": string;
          "organization_id": string;
          "shop_id": string;
          "legacy_id": string | null;
          "code": string;
          "label": string;
          "zone": string;
          "capacity_packages": number;
          "description": string | null;
          "is_active": boolean;
          "created_at": string;
          "updated_at": string;
        };
        Insert: {
          "id"?: string;
          "organization_id": string;
          "shop_id": string;
          "legacy_id"?: string | null;
          "code": string;
          "label": string;
          "zone": string;
          "capacity_packages": number;
          "description"?: string | null;
          "is_active"?: boolean;
          "created_at"?: string;
          "updated_at"?: string;
        };
        Update: {
          "id"?: string;
          "organization_id"?: string;
          "shop_id"?: string;
          "legacy_id"?: string | null;
          "code"?: string;
          "label"?: string;
          "zone"?: string;
          "capacity_packages"?: number;
          "description"?: string | null;
          "is_active"?: boolean;
          "created_at"?: string;
          "updated_at"?: string;
        };
        Relationships: [
          {
            foreignKeyName: "storage_locations_organization_id_shop_id_fkey";
            columns: ["organization_id","shop_id"];
            isOneToOne: false;
            referencedRelation: "shops";
            referencedColumns: ["organization_id","id"];
          }
        ];
      };
      "ticket_counters": {
        Row: {
          "shop_id": string;
          "organization_id": string;
          "prefix": string;
          "next_number": number;
          "updated_at": string;
        };
        Insert: {
          "shop_id": string;
          "organization_id": string;
          "prefix"?: string;
          "next_number"?: number;
          "updated_at"?: string;
        };
        Update: {
          "shop_id"?: string;
          "organization_id"?: string;
          "prefix"?: string;
          "next_number"?: number;
          "updated_at"?: string;
        };
        Relationships: [
          {
            foreignKeyName: "ticket_counters_organization_id_shop_id_fkey";
            columns: ["organization_id","shop_id"];
            isOneToOne: false;
            referencedRelation: "shops";
            referencedColumns: ["organization_id","id"];
          }
        ];
      };
      "usage_counters": {
        Row: {
          "id": string;
          "organization_id": string;
          "shop_id": string | null;
          "metric": string;
          "period_start": string;
          "quantity": number;
          "updated_at": string;
        };
        Insert: {
          "id"?: string;
          "organization_id": string;
          "shop_id"?: string | null;
          "metric": string;
          "period_start": string;
          "quantity"?: number;
          "updated_at"?: string;
        };
        Update: {
          "id"?: string;
          "organization_id"?: string;
          "shop_id"?: string | null;
          "metric"?: string;
          "period_start"?: string;
          "quantity"?: number;
          "updated_at"?: string;
        };
        Relationships: [
          {
            foreignKeyName: "usage_counters_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "usage_counters_organization_id_shop_id_fkey";
            columns: ["organization_id","shop_id"];
            isOneToOne: false;
            referencedRelation: "shops";
            referencedColumns: ["organization_id","id"];
          }
        ];
      };
      "workspace_snapshots": {
        Row: {
          "shop_id": string;
          "organization_id": string;
          "data": Json;
          "version": number;
          "created_by": string | null;
          "updated_by": string | null;
          "created_at": string;
          "updated_at": string;
        };
        Insert: {
          "shop_id": string;
          "organization_id": string;
          "data"?: Json;
          "version"?: number;
          "created_by"?: string | null;
          "updated_by"?: string | null;
          "created_at"?: string;
          "updated_at"?: string;
        };
        Update: {
          "shop_id"?: string;
          "organization_id"?: string;
          "data"?: Json;
          "version"?: number;
          "created_by"?: string | null;
          "updated_by"?: string | null;
          "created_at"?: string;
          "updated_at"?: string;
        };
        Relationships: [
          {
            foreignKeyName: "workspace_snapshots_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["user_id"];
          },
          {
            foreignKeyName: "workspace_snapshots_organization_id_shop_id_fkey";
            columns: ["organization_id","shop_id"];
            isOneToOne: false;
            referencedRelation: "shops";
            referencedColumns: ["organization_id","id"];
          },
          {
            foreignKeyName: "workspace_snapshots_updated_by_fkey";
            columns: ["updated_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["user_id"];
          }
        ];
      };
    };
    Views: {
      [_ in never]: never;
    };
    Functions: {
      "accept_customer_link_invitation": {
        Args: {
          "p_token_hash": string;
        };
        Returns: Json;
      };
      "accept_pickup_request": {
        Args: {
          "p_request_id": string;
          "p_staff_notes"?: string | null;
        };
        Returns: Database["public"]["Tables"]["pickup_requests"]["Row"];
      };
      "accept_staff_invitation": {
        Args: {
          "p_token_hash": string;
        };
        Returns: Json;
      };
      "admin_add_support_note": {
        Args: {
          "p_organization_id": string;
          "p_category": string;
          "p_note": string;
          "p_shop_id"?: string | null;
        };
        Returns: Json;
      };
      "admin_platform_command": {
        Args: {
          "p_action": string;
          "p_payload"?: Json | null;
        };
        Returns: Json;
      };
      "admin_set_organization_status": {
        Args: {
          "p_organization_id": string;
          "p_status": string;
          "p_note"?: string | null;
        };
        Returns: Json;
      };
      "admin_set_shop_subscription": {
        Args: {
          "p_shop_id": string;
          "p_plan": string;
          "p_status": string;
          "p_renews_on"?: string | null;
          "p_note"?: string | null;
        };
        Returns: Json;
      };
      "admin_update_platform_config": {
        Args: {
          "p_registrations_open": boolean;
          "p_support_message": string;
          "p_support_message_tone": string;
        };
        Returns: Json;
      };
      "approve_customer_link_request": {
        Args: {
          "p_request_id": string;
          "p_customer_id": string;
          "p_verification_method": string;
          "p_human_verification_confirmed": boolean;
        };
        Returns: Json;
      };
      "approve_pickup_quote": {
        Args: {
          "p_intake_id": string;
          "p_accept": boolean;
        };
        Returns: Database["public"]["Tables"]["pickup_intakes"]["Row"];
      };
      "assign_delivery_task": {
        Args: {
          "p_task_id": string;
          "p_employee_id": string;
        };
        Returns: Database["public"]["Tables"]["logistics_tasks"]["Row"];
      };
      "assign_pickup_task": {
        Args: {
          "p_task_id": string;
          "p_employee_id": string;
        };
        Returns: Database["public"]["Tables"]["logistics_tasks"]["Row"];
      };
      "cancel_customer_link_request": {
        Args: {
          "p_request_id": string;
        };
        Returns: Json;
      };
      "cancel_my_pickup_request": {
        Args: {
          "p_request_id": string;
        };
        Returns: Database["public"]["Tables"]["pickup_requests"]["Row"];
      };
      "cancel_pickup_task": {
        Args: {
          "p_task_id": string;
          "p_reason": string;
          "p_notes"?: string | null;
        };
        Returns: Database["public"]["Tables"]["logistics_tasks"]["Row"];
      };
      "choose_counter_pickup": {
        Args: {
          "p_order_id": string;
        };
        Returns: Database["public"]["Tables"]["orders"]["Row"];
      };
      "complete_order_delivery": {
        Args: {
          "p_task_id": string;
          "p_payment_method": string;
          "p_external_reference"?: string | null;
          "p_recipient_name"?: string | null;
          "p_delivery_code"?: string | null;
          "p_proof_notes"?: string | null;
        };
        Returns: Database["public"]["Tables"]["logistics_tasks"]["Row"];
      };
      "complete_order_line_operation": {
        Args: {
          "p_order_id": string;
          "p_line_index": number;
          "p_operation": string;
        };
        Returns: Database["public"]["Tables"]["order_line_operations"]["Row"];
      };
      "configure_catalog_operations": {
        Args: {
          "p_catalog_item_id": string;
          "p_operations": Json;
        };
        Returns: Database["public"]["Tables"]["service_catalog_items"]["Row"];
      };
      "courier_complete_pickup": {
        Args: {
          "p_task_id": string;
          "p_collected_bags"?: number | null;
        };
        Returns: Database["public"]["Tables"]["logistics_tasks"]["Row"];
      };
      "courier_fail_pickup": {
        Args: {
          "p_task_id": string;
          "p_reason": string;
          "p_notes"?: string | null;
        };
        Returns: Database["public"]["Tables"]["logistics_tasks"]["Row"];
      };
      "courier_mark_pickup_arrived": {
        Args: {
          "p_task_id": string;
        };
        Returns: Database["public"]["Tables"]["logistics_tasks"]["Row"];
      };
      "courier_start_pickup": {
        Args: {
          "p_task_id": string;
        };
        Returns: Database["public"]["Tables"]["logistics_tasks"]["Row"];
      };
      "create_customer_link_invitation": {
        Args: {
          "p_shop_id": string;
          "p_customer_id": string;
          "p_token_hash": string;
        };
        Returns: Json;
      };
      "create_customer_order": {
        Args: {
          "p_shop_id": string;
          "p_customer_id": string;
          "p_lines": Json;
          "p_promised_at": string;
          "p_idempotency_key": string;
          "p_service_category"?: string | null;
          "p_pickup_option"?: string | null;
          "p_notes"?: string | null;
          "p_origin"?: string | null;
          "p_fulfillment_method"?: string | null;
          "p_collection_address"?: string | null;
          "p_collection_address_details"?: string | null;
          "p_collection_date"?: string | null;
          "p_collection_time_slot"?: string | null;
          "p_delivery_address"?: string | null;
          "p_delivery_address_details"?: string | null;
          "p_delivery_date"?: string | null;
          "p_delivery_time_slot"?: string | null;
        };
        Returns: Database["public"]["Tables"]["orders"]["Row"];
      };
      "create_my_organization": {
        Args: {
          "p_organization_name": string;
          "p_shop_name": string;
          "p_city"?: string | null;
          "p_address"?: string | null;
          "p_phone_display"?: string | null;
          "p_shop_email"?: string | null;
          "p_tagline"?: string | null;
          "p_pickup_fee_xof"?: number | null;
          "p_delivery_fee_xof"?: number | null;
          "p_seed_catalog"?: boolean | null;
        };
        Returns: Json;
      };
      "create_my_pickup_declaration": {
        Args: {
          "p_shop_id": string;
          "p_customer_id": string;
          "p_items": Json;
          "p_address": string;
          "p_address_details"?: string | null;
          "p_requested_date"?: string | null;
          "p_requested_time_slot"?: string | null;
          "p_estimated_bags"?: number | null;
          "p_instructions"?: string | null;
          "p_idempotency_key"?: string | null;
          "p_location_latitude"?: number | null;
          "p_location_longitude"?: number | null;
          "p_location_accuracy_m"?: number | null;
          "p_location_source"?: string | null;
          "p_location_recorded_at"?: string | null;
        };
        Returns: Database["public"]["Tables"]["pickup_requests"]["Row"];
      };
      "create_my_pickup_request": {
        Args: {
          "p_shop_id": string;
          "p_customer_id": string;
          "p_address": string;
          "p_address_details": string;
          "p_requested_date": string;
          "p_requested_time_slot": string;
          "p_estimated_bags": number;
          "p_instructions": string;
          "p_idempotency_key": string;
          "p_location_latitude": number;
          "p_location_longitude": number;
          "p_location_accuracy_m": number;
          "p_location_source": string;
          "p_location_recorded_at": string;
        };
        Returns: Database["public"]["Tables"]["pickup_requests"]["Row"];
      };
      "create_my_pickup_with_order": {
        Args: {
          "p_shop_id": string;
          "p_customer_id": string;
          "p_lines": Json;
          "p_promised_at": string;
          "p_delivery_date": string;
          "p_delivery_time_slot": string;
          "p_address": string;
          "p_address_details": string;
          "p_requested_date": string;
          "p_requested_time_slot": string;
          "p_estimated_bags": number;
          "p_instructions": string;
          "p_idempotency_key": string;
          "p_location_latitude": number;
          "p_location_longitude": number;
          "p_location_accuracy_m": number;
          "p_location_source": string;
          "p_location_recorded_at": string;
        };
        Returns: Database["public"]["Tables"]["pickup_requests"]["Row"];
      };
      "create_order": {
        Args: {
          "p_shop_id": string;
          "p_customer_id": string;
          "p_lines": Json;
          "p_promised_at": string;
          "p_idempotency_key": string;
          "p_service_category"?: string | null;
          "p_pickup_option"?: string | null;
          "p_discount_percent"?: number | null;
          "p_collection_fee_xof"?: number | null;
          "p_delivery_fee_xof"?: number | null;
          "p_notes"?: string | null;
          "p_origin"?: string | null;
          "p_fulfillment_method"?: string | null;
          "p_collection_address"?: string | null;
          "p_collection_address_details"?: string | null;
          "p_collection_date"?: string | null;
          "p_collection_time_slot"?: string | null;
          "p_delivery_address"?: string | null;
          "p_delivery_address_details"?: string | null;
          "p_delivery_date"?: string | null;
          "p_delivery_time_slot"?: string | null;
        };
        Returns: Database["public"]["Tables"]["orders"]["Row"];
      };
      "create_order_from_pickup_intake": {
        Args: {
          "p_intake_id": string;
        };
        Returns: Database["public"]["Tables"]["orders"]["Row"];
      };
      "create_staff_invitation": {
        Args: {
          "p_shop_id": string;
          "p_employee_id": string;
          "p_email": string;
          "p_token_hash": string;
        };
        Returns: string;
      };
      "fail_order_delivery": {
        Args: {
          "p_task_id": string;
          "p_reason": string;
          "p_notes"?: string | null;
        };
        Returns: Database["public"]["Tables"]["logistics_tasks"]["Row"];
      };
      "get_my_support_snapshot": {
        Args: {
          [_ in never]: never;
        };
        Returns: Json;
      };
      "get_payment_totals": {
        Args: {
          "p_shop_id": string;
          "p_business_date": string;
        };
        Returns: Json;
      };
      "get_platform_admin_snapshot": {
        Args: {
          [_ in never]: never;
        };
        Returns: Json;
      };
      "get_platform_operations_snapshot": {
        Args: {
          [_ in never]: never;
        };
        Returns: Json;
      };
      "get_platform_public_config": {
        Args: {
          [_ in never]: never;
        };
        Returns: Json;
      };
      "get_shop_subscription_state": {
        Args: {
          "p_shop_id": string;
        };
        Returns: Json;
      };
      "get_workspace_snapshot": {
        Args: {
          "target_shop_id": string;
        };
        Returns: Json;
      };
      "list_active_customer_links": {
        Args: {
          "p_organization_id": string;
        };
        Returns: Json;
      };
      "list_customer_link_candidates": {
        Args: {
          "p_request_id": string;
          "p_search"?: string | null;
        };
        Returns: Json;
      };
      "list_customer_link_invitations": {
        Args: {
          "p_customer_id": string;
        };
        Returns: Json;
      };
      "list_my_customer_link_requests": {
        Args: {
          [_ in never]: never;
        };
        Returns: Json;
      };
      "list_my_customer_notifications": {
        Args: {
          "p_limit"?: number | null;
        };
        Returns: Json;
      };
      "list_my_service_catalog": {
        Args: {
          "p_shop_id": string;
        };
        Returns: Json;
      };
      "lookup_pressing_by_public_slug": {
        Args: {
          "p_public_slug": string;
        };
        Returns: Json;
      };
      "mark_all_customer_notifications_read": {
        Args: {
          [_ in never]: never;
        };
        Returns: Json;
      };
      "mark_customer_notification_read": {
        Args: {
          "p_delivery_id": string;
        };
        Returns: Json;
      };
      "mark_order_delivered": {
        Args: {
          "p_order_id": string;
        };
        Returns: Database["public"]["Tables"]["orders"]["Row"];
      };
      "notify_pickup_request_push": {
        Args: {
          [_ in never]: never;
        };
        Returns: string;
      };
      "record_order_payment": {
        Args: {
          "p_order_id": string;
          "p_amount_xof": number;
          "p_method": string;
          "p_provider": string;
          "p_idempotency_key": string;
          "p_external_reference"?: string | null;
          "p_metadata"?: Json | null;
        };
        Returns: Database["public"]["Tables"]["payments"]["Row"];
      };
      "record_pickup_intake": {
        Args: {
          "p_task_id": string;
          "p_counted_bags": number;
          "p_anomaly_note"?: string | null;
        };
        Returns: Database["public"]["Tables"]["pickup_intakes"]["Row"];
      };
      "record_pickup_intake_lines": {
        Args: {
          "p_intake_id": string;
          "p_lines": Json;
        };
        Returns: Database["public"]["Tables"]["pickup_intakes"]["Row"];
      };
      "refund_order_payment": {
        Args: {
          "p_payment_id": string;
          "p_amount_xof": number;
          "p_idempotency_key": string;
          "p_reason"?: string | null;
          "p_external_reference"?: string | null;
        };
        Returns: Database["public"]["Tables"]["payments"]["Row"];
      };
      "reject_customer_link_request": {
        Args: {
          "p_request_id": string;
          "p_reason_code": string;
          "p_rejection_message"?: string | null;
        };
        Returns: Json;
      };
      "request_order_delivery": {
        Args: {
          "p_order_id": string;
          "p_address": string;
          "p_address_details"?: string | null;
          "p_date"?: string | null;
          "p_time_slot"?: string | null;
          "p_note"?: string | null;
        };
        Returns: Database["public"]["Tables"]["delivery_requests"]["Row"];
      };
      "request_subscription_plan": {
        Args: {
          "p_shop_id": string;
          "p_plan": string;
        };
        Returns: Json;
      };
      "reschedule_pickup_task": {
        Args: {
          "p_task_id": string;
          "p_address": string;
          "p_address_details": string;
          "p_scheduled_date": string;
          "p_time_slot": string;
          "p_estimated_bags": number;
          "p_instructions": string;
          "p_employee_id"?: string | null;
        };
        Returns: Database["public"]["Tables"]["logistics_tasks"]["Row"];
      };
      "review_pickup_request": {
        Args: {
          "p_request_id": string;
          "p_target_status": string;
          "p_staff_notes"?: string | null;
        };
        Returns: Database["public"]["Tables"]["pickup_requests"]["Row"];
      };
      "revoke_customer_link": {
        Args: {
          "p_link_id": string;
        };
        Returns: Json;
      };
      "revoke_customer_link_invitation": {
        Args: {
          "p_invitation_id": string;
        };
        Returns: Json;
      };
      "run_platform_automations": {
        Args: {
          [_ in never]: never;
        };
        Returns: Json;
      };
      "save_workspace_snapshot": {
        Args: {
          "target_shop_id": string;
          "patch": Json;
          "expected_version": number;
        };
        Returns: Json;
      };
      "set_service_catalog_images": {
        Args: {
          "p_shop_id": string;
          "p_images": Json;
        };
        Returns: number;
      };
      "start_order_delivery": {
        Args: {
          "p_task_id": string;
        };
        Returns: Database["public"]["Tables"]["logistics_tasks"]["Row"];
      };
      "submit_customer_link_request": {
        Args: {
          "p_public_slug": string;
        };
        Returns: Json;
      };
      "sync_employee_roster": {
        Args: {
          "p_shop_id": string;
          "p_local_id": string;
          "p_full_name": string;
          "p_phone"?: string | null;
          "p_position"?: string | null;
          "p_status"?: string | null;
          "p_hired_on"?: string | null;
          "p_notes"?: string | null;
        };
        Returns: string;
      };
      "sync_service_catalog": {
        Args: {
          "p_shop_id": string;
          "p_items": Json;
        };
        Returns: Json;
      };
      "tenant_support_command": {
        Args: {
          "p_action": string;
          "p_payload"?: Json | null;
        };
        Returns: Json;
      };
      "transition_order_status": {
        Args: {
          "p_order_id": string;
          "p_target_status": string;
          "p_expected_status"?: string | null;
          "p_note"?: string | null;
          "p_visibility"?: string | null;
        };
        Returns: Database["public"]["Tables"]["orders"]["Row"];
      };
    };
    Enums: {
      [_ in never]: never;
    };
    CompositeTypes: {
      [_ in never]: never;
    };
  };
};

export type Tables<T extends keyof Database["public"]["Tables"]> =
  Database["public"]["Tables"][T]["Row"];

export type TablesInsert<T extends keyof Database["public"]["Tables"]> =
  Database["public"]["Tables"][T]["Insert"];

export type TablesUpdate<T extends keyof Database["public"]["Tables"]> =
  Database["public"]["Tables"][T]["Update"];

export type Enums<T extends keyof Database["public"]["Enums"]> =
  Database["public"]["Enums"][T];
