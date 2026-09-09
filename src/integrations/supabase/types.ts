export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.5"
  }
  public: {
    Tables: {
      atlas_entity_map: {
        Row: {
          atlas_entity_id: string | null
          attempts: number
          contract_version: string
          created_at: string
          entity_id: string
          entity_type: string
          external_id: string
          id: string
          last_error: string | null
          sync_status: Database["public"]["Enums"]["atlas_sync_status"]
          updated_at: string
        }
        Insert: {
          atlas_entity_id?: string | null
          attempts?: number
          contract_version?: string
          created_at?: string
          entity_id: string
          entity_type: string
          external_id: string
          id?: string
          last_error?: string | null
          sync_status?: Database["public"]["Enums"]["atlas_sync_status"]
          updated_at?: string
        }
        Update: {
          atlas_entity_id?: string | null
          attempts?: number
          contract_version?: string
          created_at?: string
          entity_id?: string
          entity_type?: string
          external_id?: string
          id?: string
          last_error?: string | null
          sync_status?: Database["public"]["Enums"]["atlas_sync_status"]
          updated_at?: string
        }
        Relationships: []
      }
      atlas_knowledge_cache: {
        Row: {
          contract_version: string
          created_at: string
          domain: string
          fetched_at: string
          id: string
          knowledge_version: string
          payload: Json
          query_key: string
          stale_after: string
          updated_at: string
        }
        Insert: {
          contract_version: string
          created_at?: string
          domain: string
          fetched_at?: string
          id?: string
          knowledge_version: string
          payload: Json
          query_key: string
          stale_after?: string
          updated_at?: string
        }
        Update: {
          contract_version?: string
          created_at?: string
          domain?: string
          fetched_at?: string
          id?: string
          knowledge_version?: string
          payload?: Json
          query_key?: string
          stale_after?: string
          updated_at?: string
        }
        Relationships: []
      }
      atlas_outbox: {
        Row: {
          attempts: number
          causation_id: string | null
          contract_version: string
          correlation_id: string | null
          created_at: string
          destination: string | null
          envelope: Json | null
          event_id: string
          event_name: string
          event_type: string | null
          event_version: string | null
          id: string
          idempotency_key: string | null
          last_error: string | null
          next_attempt_at: string
          occurred_at: string
          payload: Json
          property_id: string | null
          purpose: string | null
          source_sequence: number
          status: Database["public"]["Enums"]["atlas_sync_status"]
          subject_entity_id: string | null
          subject_entity_type: string
          subject_ref: string | null
          transport: string
          updated_at: string
        }
        Insert: {
          attempts?: number
          causation_id?: string | null
          contract_version?: string
          correlation_id?: string | null
          created_at?: string
          destination?: string | null
          envelope?: Json | null
          event_id: string
          event_name: string
          event_type?: string | null
          event_version?: string | null
          id?: string
          idempotency_key?: string | null
          last_error?: string | null
          next_attempt_at?: string
          occurred_at: string
          payload?: Json
          property_id?: string | null
          purpose?: string | null
          source_sequence?: number
          status?: Database["public"]["Enums"]["atlas_sync_status"]
          subject_entity_id?: string | null
          subject_entity_type: string
          subject_ref?: string | null
          transport?: string
          updated_at?: string
        }
        Update: {
          attempts?: number
          causation_id?: string | null
          contract_version?: string
          correlation_id?: string | null
          created_at?: string
          destination?: string | null
          envelope?: Json | null
          event_id?: string
          event_name?: string
          event_type?: string | null
          event_version?: string | null
          id?: string
          idempotency_key?: string | null
          last_error?: string | null
          next_attempt_at?: string
          occurred_at?: string
          payload?: Json
          property_id?: string | null
          purpose?: string | null
          source_sequence?: number
          status?: Database["public"]["Enums"]["atlas_sync_status"]
          subject_entity_id?: string | null
          subject_entity_type?: string
          subject_ref?: string | null
          transport?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "atlas_outbox_property_id_fkey"
            columns: ["property_id"]
            isOneToOne: false
            referencedRelation: "properties"
            referencedColumns: ["id"]
          },
        ]
      }
      integration_delivery_attempts: {
        Row: {
          attempt: number
          classification: string
          correlation_id: string | null
          created_at: string
          delivery_id: string
          detail: string | null
          direction: string
          event_type: string
          id: string
          inbound_event_id: string | null
          outbox_id: string | null
          response_status: number | null
        }
        Insert: {
          attempt: number
          classification: string
          correlation_id?: string | null
          created_at?: string
          delivery_id: string
          detail?: string | null
          direction: string
          event_type: string
          id?: string
          inbound_event_id?: string | null
          outbox_id?: string | null
          response_status?: number | null
        }
        Update: {
          attempt?: number
          classification?: string
          correlation_id?: string | null
          created_at?: string
          delivery_id?: string
          detail?: string | null
          direction?: string
          event_type?: string
          id?: string
          inbound_event_id?: string | null
          outbox_id?: string | null
          response_status?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "integration_delivery_attempts_inbound_fkey"
            columns: ["inbound_event_id"]
            isOneToOne: false
            referencedRelation: "integration_inbound_events"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "integration_delivery_attempts_outbox_id_fkey"
            columns: ["outbox_id"]
            isOneToOne: false
            referencedRelation: "atlas_outbox"
            referencedColumns: ["id"]
          },
        ]
      }
      integration_inbound_events: {
        Row: {
          applied_at: string | null
          causation_id: string | null
          correlation_id: string | null
          delivery_id: string
          destination: string
          envelope: Json
          event_id: string
          event_type: string
          event_version: string
          id: string
          idempotency_key: string
          occurred_at: string
          processing_detail: string | null
          processing_state: string
          purpose: string
          received_at: string
          source: string
          subject_ref: string | null
          subject_type: string | null
          verification: string
        }
        Insert: {
          applied_at?: string | null
          causation_id?: string | null
          correlation_id?: string | null
          delivery_id: string
          destination: string
          envelope: Json
          event_id: string
          event_type: string
          event_version: string
          id?: string
          idempotency_key: string
          occurred_at: string
          processing_detail?: string | null
          processing_state?: string
          purpose: string
          received_at?: string
          source: string
          subject_ref?: string | null
          subject_type?: string | null
          verification: string
        }
        Update: {
          applied_at?: string | null
          causation_id?: string | null
          correlation_id?: string | null
          delivery_id?: string
          destination?: string
          envelope?: Json
          event_id?: string
          event_type?: string
          event_version?: string
          id?: string
          idempotency_key?: string
          occurred_at?: string
          processing_detail?: string | null
          processing_state?: string
          purpose?: string
          received_at?: string
          source?: string
          subject_ref?: string | null
          subject_type?: string | null
          verification?: string
        }
        Relationships: []
      }
      material_applications: {
        Row: {
          atlas_entity_id: string | null
          atlas_sync_status: Database["public"]["Enums"]["atlas_sync_status"]
          confidence: number
          created_at: string
          entity_type: string
          id: string
          installed_at: string | null
          material_identity_id: string
          performance_notes: string | null
          property_id: string
          provenance: Json
          quantity: number | null
          status: string
          stewardship_boundary: string
          surface: string | null
          twin_element_id: string | null
          unit: string | null
          updated_at: string
          warranty: Json
        }
        Insert: {
          atlas_entity_id?: string | null
          atlas_sync_status?: Database["public"]["Enums"]["atlas_sync_status"]
          confidence?: number
          created_at?: string
          entity_type?: string
          id?: string
          installed_at?: string | null
          material_identity_id: string
          performance_notes?: string | null
          property_id: string
          provenance?: Json
          quantity?: number | null
          status?: string
          stewardship_boundary?: string
          surface?: string | null
          twin_element_id?: string | null
          unit?: string | null
          updated_at?: string
          warranty?: Json
        }
        Update: {
          atlas_entity_id?: string | null
          atlas_sync_status?: Database["public"]["Enums"]["atlas_sync_status"]
          confidence?: number
          created_at?: string
          entity_type?: string
          id?: string
          installed_at?: string | null
          material_identity_id?: string
          performance_notes?: string | null
          property_id?: string
          provenance?: Json
          quantity?: number | null
          status?: string
          stewardship_boundary?: string
          surface?: string | null
          twin_element_id?: string | null
          unit?: string | null
          updated_at?: string
          warranty?: Json
        }
        Relationships: [
          {
            foreignKeyName: "material_applications_material_identity_id_fkey"
            columns: ["material_identity_id"]
            isOneToOne: false
            referencedRelation: "material_identities"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "material_applications_property_id_fkey"
            columns: ["property_id"]
            isOneToOne: false
            referencedRelation: "properties"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "material_applications_twin_element_id_fkey"
            columns: ["twin_element_id"]
            isOneToOne: false
            referencedRelation: "twin_elements"
            referencedColumns: ["id"]
          },
        ]
      }
      material_identities: {
        Row: {
          atlas_entity_id: string | null
          atlas_sync_status: Database["public"]["Enums"]["atlas_sync_status"]
          category: string
          colour: string | null
          commercial: Json
          confidence: number
          created_at: string
          created_by: string | null
          display_name: string
          entity_type: string
          finish: string | null
          id: string
          is_curated: boolean
          manufacturer: string | null
          physical: Json
          product_family: string | null
          provenance: Json
          relationships: Json
          sku: string | null
          stewardship_boundary: string
          supplier_name: string | null
          texture_url: string | null
          trade: string | null
          updated_at: string
        }
        Insert: {
          atlas_entity_id?: string | null
          atlas_sync_status?: Database["public"]["Enums"]["atlas_sync_status"]
          category: string
          colour?: string | null
          commercial?: Json
          confidence?: number
          created_at?: string
          created_by?: string | null
          display_name: string
          entity_type?: string
          finish?: string | null
          id?: string
          is_curated?: boolean
          manufacturer?: string | null
          physical?: Json
          product_family?: string | null
          provenance?: Json
          relationships?: Json
          sku?: string | null
          stewardship_boundary?: string
          supplier_name?: string | null
          texture_url?: string | null
          trade?: string | null
          updated_at?: string
        }
        Update: {
          atlas_entity_id?: string | null
          atlas_sync_status?: Database["public"]["Enums"]["atlas_sync_status"]
          category?: string
          colour?: string | null
          commercial?: Json
          confidence?: number
          created_at?: string
          created_by?: string | null
          display_name?: string
          entity_type?: string
          finish?: string | null
          id?: string
          is_curated?: boolean
          manufacturer?: string | null
          physical?: Json
          product_family?: string | null
          provenance?: Json
          relationships?: Json
          sku?: string | null
          stewardship_boundary?: string
          supplier_name?: string | null
          texture_url?: string | null
          trade?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      material_sources: {
        Row: {
          atlas_entity_id: string | null
          atlas_sync_status: Database["public"]["Enums"]["atlas_sync_status"]
          confidence: number
          created_at: string
          entity_type: string
          id: string
          kind: Database["public"]["Enums"]["material_source_kind"]
          material_identity_id: string
          observed_at: string
          payload: Json
          provenance: Json
          source_reference: string | null
          stewardship_boundary: string
          updated_at: string
        }
        Insert: {
          atlas_entity_id?: string | null
          atlas_sync_status?: Database["public"]["Enums"]["atlas_sync_status"]
          confidence?: number
          created_at?: string
          entity_type?: string
          id?: string
          kind: Database["public"]["Enums"]["material_source_kind"]
          material_identity_id: string
          observed_at?: string
          payload?: Json
          provenance?: Json
          source_reference?: string | null
          stewardship_boundary?: string
          updated_at?: string
        }
        Update: {
          atlas_entity_id?: string | null
          atlas_sync_status?: Database["public"]["Enums"]["atlas_sync_status"]
          confidence?: number
          created_at?: string
          entity_type?: string
          id?: string
          kind?: Database["public"]["Enums"]["material_source_kind"]
          material_identity_id?: string
          observed_at?: string
          payload?: Json
          provenance?: Json
          source_reference?: string | null
          stewardship_boundary?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "material_sources_material_identity_id_fkey"
            columns: ["material_identity_id"]
            isOneToOne: false
            referencedRelation: "material_identities"
            referencedColumns: ["id"]
          },
        ]
      }
      properties: {
        Row: {
          atlas_entity_id: string | null
          atlas_sync_status: Database["public"]["Enums"]["atlas_sync_status"]
          confidence: number
          created_at: string
          display_name: string | null
          entity_type: string
          formatted_address: string
          guest_token: string | null
          id: string
          latitude: number | null
          longitude: number | null
          lot_details: Json
          owner_id: string | null
          place_id: string | null
          provenance: Json
          share_token: string | null
          source: Database["public"]["Enums"]["evidence_source"]
          stewardship_boundary: string
          updated_at: string
        }
        Insert: {
          atlas_entity_id?: string | null
          atlas_sync_status?: Database["public"]["Enums"]["atlas_sync_status"]
          confidence?: number
          created_at?: string
          display_name?: string | null
          entity_type?: string
          formatted_address: string
          guest_token?: string | null
          id?: string
          latitude?: number | null
          longitude?: number | null
          lot_details?: Json
          owner_id?: string | null
          place_id?: string | null
          provenance?: Json
          share_token?: string | null
          source?: Database["public"]["Enums"]["evidence_source"]
          stewardship_boundary?: string
          updated_at?: string
        }
        Update: {
          atlas_entity_id?: string | null
          atlas_sync_status?: Database["public"]["Enums"]["atlas_sync_status"]
          confidence?: number
          created_at?: string
          display_name?: string | null
          entity_type?: string
          formatted_address?: string
          guest_token?: string | null
          id?: string
          latitude?: number | null
          longitude?: number | null
          lot_details?: Json
          owner_id?: string | null
          place_id?: string | null
          provenance?: Json
          share_token?: string | null
          source?: Database["public"]["Enums"]["evidence_source"]
          stewardship_boundary?: string
          updated_at?: string
        }
        Relationships: []
      }
      property_events: {
        Row: {
          actor_id: string | null
          atlas_entity_id: string | null
          atlas_sync_status: Database["public"]["Enums"]["atlas_sync_status"]
          confidence: number
          created_at: string
          entity_type: string
          event_name: string
          id: string
          occurred_at: string
          payload: Json
          property_id: string
          provenance: Json
          source: Database["public"]["Enums"]["evidence_source"]
          stewardship_boundary: string
          subject_entity_id: string | null
          subject_entity_type: string | null
        }
        Insert: {
          actor_id?: string | null
          atlas_entity_id?: string | null
          atlas_sync_status?: Database["public"]["Enums"]["atlas_sync_status"]
          confidence?: number
          created_at?: string
          entity_type?: string
          event_name: string
          id?: string
          occurred_at?: string
          payload?: Json
          property_id: string
          provenance?: Json
          source?: Database["public"]["Enums"]["evidence_source"]
          stewardship_boundary?: string
          subject_entity_id?: string | null
          subject_entity_type?: string | null
        }
        Update: {
          actor_id?: string | null
          atlas_entity_id?: string | null
          atlas_sync_status?: Database["public"]["Enums"]["atlas_sync_status"]
          confidence?: number
          created_at?: string
          entity_type?: string
          event_name?: string
          id?: string
          occurred_at?: string
          payload?: Json
          property_id?: string
          provenance?: Json
          source?: Database["public"]["Enums"]["evidence_source"]
          stewardship_boundary?: string
          subject_entity_id?: string | null
          subject_entity_type?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "property_events_property_id_fkey"
            columns: ["property_id"]
            isOneToOne: false
            referencedRelation: "properties"
            referencedColumns: ["id"]
          },
        ]
      }
      property_evidence: {
        Row: {
          atlas_entity_id: string | null
          atlas_sync_status: Database["public"]["Enums"]["atlas_sync_status"]
          captured_at: string | null
          confidence: number
          created_at: string
          entity_type: string
          external_url: string | null
          heading: number | null
          id: string
          media_type: string | null
          metadata: Json
          notes: string | null
          property_id: string
          provenance: Json
          source: Database["public"]["Enums"]["evidence_source"]
          stewardship_boundary: string
          storage_bucket: string | null
          storage_path: string | null
          updated_at: string
        }
        Insert: {
          atlas_entity_id?: string | null
          atlas_sync_status?: Database["public"]["Enums"]["atlas_sync_status"]
          captured_at?: string | null
          confidence?: number
          created_at?: string
          entity_type?: string
          external_url?: string | null
          heading?: number | null
          id?: string
          media_type?: string | null
          metadata?: Json
          notes?: string | null
          property_id: string
          provenance?: Json
          source: Database["public"]["Enums"]["evidence_source"]
          stewardship_boundary?: string
          storage_bucket?: string | null
          storage_path?: string | null
          updated_at?: string
        }
        Update: {
          atlas_entity_id?: string | null
          atlas_sync_status?: Database["public"]["Enums"]["atlas_sync_status"]
          captured_at?: string | null
          confidence?: number
          created_at?: string
          entity_type?: string
          external_url?: string | null
          heading?: number | null
          id?: string
          media_type?: string | null
          metadata?: Json
          notes?: string | null
          property_id?: string
          provenance?: Json
          source?: Database["public"]["Enums"]["evidence_source"]
          stewardship_boundary?: string
          storage_bucket?: string | null
          storage_path?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "property_evidence_property_id_fkey"
            columns: ["property_id"]
            isOneToOne: false
            referencedRelation: "properties"
            referencedColumns: ["id"]
          },
        ]
      }
      renovation_pathways: {
        Row: {
          answers_observation_ids: string[]
          atlas_entity_id: string | null
          atlas_sync_status: Database["public"]["Enums"]["atlas_sync_status"]
          chosen_at: string | null
          confidence: number
          created_at: string
          entity_type: string
          id: string
          indicative_effort: string
          intent: string
          is_chosen: boolean
          pathway_tier: string
          property_id: string
          provenance: Json
          scope_summary: string
          stewardship_boundary: string
          twin_element_id: string | null
          updated_at: string
        }
        Insert: {
          answers_observation_ids?: string[]
          atlas_entity_id?: string | null
          atlas_sync_status?: Database["public"]["Enums"]["atlas_sync_status"]
          chosen_at?: string | null
          confidence?: number
          created_at?: string
          entity_type?: string
          id?: string
          indicative_effort: string
          intent: string
          is_chosen?: boolean
          pathway_tier: string
          property_id: string
          provenance?: Json
          scope_summary: string
          stewardship_boundary?: string
          twin_element_id?: string | null
          updated_at?: string
        }
        Update: {
          answers_observation_ids?: string[]
          atlas_entity_id?: string | null
          atlas_sync_status?: Database["public"]["Enums"]["atlas_sync_status"]
          chosen_at?: string | null
          confidence?: number
          created_at?: string
          entity_type?: string
          id?: string
          indicative_effort?: string
          intent?: string
          is_chosen?: boolean
          pathway_tier?: string
          property_id?: string
          provenance?: Json
          scope_summary?: string
          stewardship_boundary?: string
          twin_element_id?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "renovation_pathways_property_id_fkey"
            columns: ["property_id"]
            isOneToOne: false
            referencedRelation: "properties"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "renovation_pathways_twin_element_id_fkey"
            columns: ["twin_element_id"]
            isOneToOne: false
            referencedRelation: "twin_elements"
            referencedColumns: ["id"]
          },
        ]
      }
      room_observations: {
        Row: {
          atlas_entity_id: string | null
          atlas_sync_status: Database["public"]["Enums"]["atlas_sync_status"]
          basis: string
          confidence: number
          created_at: string
          entity_type: string
          id: string
          observation_kind: string
          property_id: string
          provenance: Json
          source_evidence_id: string | null
          statement: string
          stewardship_boundary: string
          twin_element_id: string | null
          updated_at: string
        }
        Insert: {
          atlas_entity_id?: string | null
          atlas_sync_status?: Database["public"]["Enums"]["atlas_sync_status"]
          basis: string
          confidence?: number
          created_at?: string
          entity_type?: string
          id?: string
          observation_kind: string
          property_id: string
          provenance?: Json
          source_evidence_id?: string | null
          statement: string
          stewardship_boundary?: string
          twin_element_id?: string | null
          updated_at?: string
        }
        Update: {
          atlas_entity_id?: string | null
          atlas_sync_status?: Database["public"]["Enums"]["atlas_sync_status"]
          basis?: string
          confidence?: number
          created_at?: string
          entity_type?: string
          id?: string
          observation_kind?: string
          property_id?: string
          provenance?: Json
          source_evidence_id?: string | null
          statement?: string
          stewardship_boundary?: string
          twin_element_id?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "room_observations_property_id_fkey"
            columns: ["property_id"]
            isOneToOne: false
            referencedRelation: "properties"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "room_observations_source_evidence_id_fkey"
            columns: ["source_evidence_id"]
            isOneToOne: false
            referencedRelation: "property_evidence"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "room_observations_twin_element_id_fkey"
            columns: ["twin_element_id"]
            isOneToOne: false
            referencedRelation: "twin_elements"
            referencedColumns: ["id"]
          },
        ]
      }
      twin_elements: {
        Row: {
          atlas_entity_id: string | null
          atlas_sync_status: Database["public"]["Enums"]["atlas_sync_status"]
          attributes: Json
          confidence: number
          created_at: string
          entity_type: string
          geometry: Json
          id: string
          kind: Database["public"]["Enums"]["twin_element_kind"]
          label: string | null
          parent_element_id: string | null
          property_id: string
          provenance: Json
          relationships: Json
          source: Database["public"]["Enums"]["evidence_source"]
          stewardship_boundary: string
          updated_at: string
        }
        Insert: {
          atlas_entity_id?: string | null
          atlas_sync_status?: Database["public"]["Enums"]["atlas_sync_status"]
          attributes?: Json
          confidence?: number
          created_at?: string
          entity_type?: string
          geometry?: Json
          id?: string
          kind: Database["public"]["Enums"]["twin_element_kind"]
          label?: string | null
          parent_element_id?: string | null
          property_id: string
          provenance?: Json
          relationships?: Json
          source?: Database["public"]["Enums"]["evidence_source"]
          stewardship_boundary?: string
          updated_at?: string
        }
        Update: {
          atlas_entity_id?: string | null
          atlas_sync_status?: Database["public"]["Enums"]["atlas_sync_status"]
          attributes?: Json
          confidence?: number
          created_at?: string
          entity_type?: string
          geometry?: Json
          id?: string
          kind?: Database["public"]["Enums"]["twin_element_kind"]
          label?: string | null
          parent_element_id?: string | null
          property_id?: string
          provenance?: Json
          relationships?: Json
          source?: Database["public"]["Enums"]["evidence_source"]
          stewardship_boundary?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "twin_elements_parent_element_id_fkey"
            columns: ["parent_element_id"]
            isOneToOne: false
            referencedRelation: "twin_elements"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "twin_elements_property_id_fkey"
            columns: ["property_id"]
            isOneToOne: false
            referencedRelation: "properties"
            referencedColumns: ["id"]
          },
        ]
      }
      user_roles: {
        Row: {
          created_at: string
          id: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        Insert: {
          created_at?: string
          id?: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          role?: Database["public"]["Enums"]["app_role"]
          user_id?: string
        }
        Relationships: []
      }
      webhook_receipts: {
        Row: {
          applied_at: string | null
          correlation_id: string | null
          event_id: string
          event_name: string
          id: string
          occurred_at: string
          payload: Json
          processing_detail: string | null
          processing_state: string
          received_at: string
          reference: string | null
          source: string
        }
        Insert: {
          applied_at?: string | null
          correlation_id?: string | null
          event_id: string
          event_name: string
          id?: string
          occurred_at: string
          payload: Json
          processing_detail?: string | null
          processing_state?: string
          received_at?: string
          reference?: string | null
          source: string
        }
        Update: {
          applied_at?: string | null
          correlation_id?: string | null
          event_id?: string
          event_name?: string
          id?: string
          occurred_at?: string
          payload?: Json
          processing_detail?: string | null
          processing_state?: string
          received_at?: string
          reference?: string | null
          source?: string
        }
        Relationships: []
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      has_role: {
        Args: {
          _role: Database["public"]["Enums"]["app_role"]
          _user_id: string
        }
        Returns: boolean
      }
      owns_property: { Args: { _property_id: string }; Returns: boolean }
    }
    Enums: {
      app_role: "admin" | "moderator" | "user"
      atlas_sync_status:
        | "local"
        | "pending"
        | "synced"
        | "diverged"
        | "failed"
        | "dead_letter"
      evidence_source:
        | "street_view"
        | "aerial"
        | "client_upload"
        | "ai_render"
        | "council_plan"
        | "lidar"
        | "other"
      material_source_kind:
        | "curated"
        | "supplier_api"
        | "manufacturer_catalogue"
        | "bim_object"
        | "spec_sheet"
        | "user_created"
      twin_element_kind:
        | "site"
        | "building"
        | "level"
        | "room"
        | "wall"
        | "opening"
        | "roof_plane"
        | "outdoor_zone"
        | "fixture"
        | "service"
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {
      app_role: ["admin", "moderator", "user"],
      atlas_sync_status: [
        "local",
        "pending",
        "synced",
        "diverged",
        "failed",
        "dead_letter",
      ],
      evidence_source: [
        "street_view",
        "aerial",
        "client_upload",
        "ai_render",
        "council_plan",
        "lidar",
        "other",
      ],
      material_source_kind: [
        "curated",
        "supplier_api",
        "manufacturer_catalogue",
        "bim_object",
        "spec_sheet",
        "user_created",
      ],
      twin_element_kind: [
        "site",
        "building",
        "level",
        "room",
        "wall",
        "opening",
        "roof_plane",
        "outdoor_zone",
        "fixture",
        "service",
      ],
    },
  },
} as const
