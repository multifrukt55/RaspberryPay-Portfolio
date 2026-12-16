export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  graphql_public: {
    Tables: {
      [_ in never]: never
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      graphql: {
        Args: {
          extensions?: Json
          operationName?: string
          query?: string
          variables?: Json
        }
        Returns: Json
      }
    }
    Enums: {
      [_ in never]: never
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
  public: {
    Tables: {
      app_users: {
        Row: {
          auth_user_id: string | null
          created_at: string
          currency: string
          display_name: string | null
          id: string
          last_seen_at: string | null
          telegram_first_name: string | null
          telegram_last_name: string | null
          telegram_user_id: number
          telegram_username: string | null
          updated_at: string
        }
        Insert: {
          auth_user_id?: string | null
          created_at?: string
          currency?: string
          display_name?: string | null
          id?: string
          last_seen_at?: string | null
          telegram_first_name?: string | null
          telegram_last_name?: string | null
          telegram_user_id: number
          telegram_username?: string | null
          updated_at?: string
        }
        Update: {
          auth_user_id?: string | null
          created_at?: string
          currency?: string
          display_name?: string | null
          id?: string
          last_seen_at?: string | null
          telegram_first_name?: string | null
          telegram_last_name?: string | null
          telegram_user_id?: number
          telegram_username?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      user_activity_events: {
        Row: {
          app_user_id: string
          created_at: string
          event_type: string
          id: string
        }
        Insert: {
          app_user_id: string
          created_at?: string
          event_type: string
          id?: string
        }
        Update: {
          app_user_id?: string
          created_at?: string
          event_type?: string
          id?: string
        }
        Relationships: [
          {
            foreignKeyName: "user_activity_events_app_user_id_fkey"
            columns: ["app_user_id"]
            isOneToOne: false
            referencedRelation: "app_users"
            referencedColumns: ["id"]
          },
        ]
      }
      client_container_debts: {
        Row: {
          client_id: string
          container_type_id: string
          created_at: string
          id: string
          quantity: number
          side: string
          updated_at: string
        }
        Insert: {
          client_id: string
          container_type_id: string
          created_at?: string
          id?: string
          quantity: number
          side: string
          updated_at?: string
        }
        Update: {
          client_id?: string
          container_type_id?: string
          created_at?: string
          id?: string
          quantity?: number
          side?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "client_container_debts_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "client_container_debts_container_type_id_fkey"
            columns: ["container_type_id"]
            isOneToOne: false
            referencedRelation: "container_types"
            referencedColumns: ["id"]
          },
        ]
      }
      client_money_debts: {
        Row: {
          amount: number
          client_id: string
          comment: string | null
          created_at: string
          id: string
          side: string
          updated_at: string
        }
        Insert: {
          amount: number
          client_id: string
          comment?: string | null
          created_at?: string
          id?: string
          side: string
          updated_at?: string
        }
        Update: {
          amount?: number
          client_id?: string
          comment?: string | null
          created_at?: string
          id?: string
          side?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "client_money_debts_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
        ]
      }
      client_tag_links: {
        Row: {
          client_id: string
          tag_id: string
        }
        Insert: {
          client_id: string
          tag_id: string
        }
        Update: {
          client_id?: string
          tag_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "client_tag_links_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "client_tag_links_tag_id_fkey"
            columns: ["tag_id"]
            isOneToOne: false
            referencedRelation: "client_tags"
            referencedColumns: ["id"]
          },
        ]
      }
      client_tags: {
        Row: {
          archived: boolean
          color_key: string | null
          created_at: string
          id: string
          name: string
          owner_id: string
          sort_order: number
        }
        Insert: {
          archived?: boolean
          color_key?: string | null
          created_at?: string
          id?: string
          name: string
          owner_id?: string
          sort_order?: number
        }
        Update: {
          archived?: boolean
          color_key?: string | null
          created_at?: string
          id?: string
          name?: string
          owner_id?: string
          sort_order?: number
        }
        Relationships: [
          {
            foreignKeyName: "client_tags_owner_id_fkey"
            columns: ["owner_id"]
            isOneToOne: false
            referencedRelation: "app_users"
            referencedColumns: ["id"]
          },
        ]
      }
      clients: {
        Row: {
          archived: boolean
          category: string | null
          id: string
          location: string | null
          money_debt_amount: number
          money_debt_comment: string | null
          money_debt_side: string | null
          name: string
          notes: string | null
          owner_id: string
          phone: string | null
        }
        Insert: {
          archived?: boolean
          category?: string | null
          id?: string
          location?: string | null
          money_debt_amount?: number
          money_debt_comment?: string | null
          money_debt_side?: string | null
          name: string
          notes?: string | null
          owner_id?: string
          phone?: string | null
        }
        Update: {
          archived?: boolean
          category?: string | null
          id?: string
          location?: string | null
          money_debt_amount?: number
          money_debt_comment?: string | null
          money_debt_side?: string | null
          name?: string
          notes?: string | null
          owner_id?: string
          phone?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "clients_owner_id_fkey"
            columns: ["owner_id"]
            isOneToOne: false
            referencedRelation: "app_users"
            referencedColumns: ["id"]
          },
        ]
      }
      container_movements: {
        Row: {
          client_id: string
          comment: string | null
          container_type_id: string
          created_at: string
          direction: Database["public"]["Enums"]["container_direction"]
          id: string
          operation_id: string | null
          owner: Database["public"]["Enums"]["container_owner"]
          quantity: number
        }
        Insert: {
          client_id: string
          comment?: string | null
          container_type_id: string
          created_at?: string
          direction: Database["public"]["Enums"]["container_direction"]
          id?: string
          operation_id?: string | null
          owner: Database["public"]["Enums"]["container_owner"]
          quantity: number
        }
        Update: {
          client_id?: string
          comment?: string | null
          container_type_id?: string
          created_at?: string
          direction?: Database["public"]["Enums"]["container_direction"]
          id?: string
          operation_id?: string | null
          owner?: Database["public"]["Enums"]["container_owner"]
          quantity?: number
        }
        Relationships: [
          {
            foreignKeyName: "container_movements_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "container_movements_container_type_id_fkey"
            columns: ["container_type_id"]
            isOneToOne: false
            referencedRelation: "container_types"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "container_movements_operation_id_fkey"
            columns: ["operation_id"]
            isOneToOne: false
            referencedRelation: "operations"
            referencedColumns: ["id"]
          },
        ]
      }
      container_types: {
        Row: {
          archived: boolean
          id: string
          name: string
          owner_id: string | null
          weight: number
        }
        Insert: {
          archived?: boolean
          id?: string
          name: string
          owner_id?: string | null
          weight: number
        }
        Update: {
          archived?: boolean
          id?: string
          name?: string
          owner_id?: string | null
          weight?: number
        }
        Relationships: [
          {
            foreignKeyName: "container_types_owner_id_fkey"
            columns: ["owner_id"]
            isOneToOne: false
            referencedRelation: "app_users"
            referencedColumns: ["id"]
          },
        ]
      }
      locations: {
        Row: {
          created_at: string
          id: string
          name: string
          owner_id: string
        }
        Insert: {
          created_at?: string
          id?: string
          name: string
          owner_id?: string
        }
        Update: {
          created_at?: string
          id?: string
          name?: string
          owner_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "locations_owner_id_fkey"
            columns: ["owner_id"]
            isOneToOne: false
            referencedRelation: "app_users"
            referencedColumns: ["id"]
          },
        ]
      }
      measurements: {
        Row: {
          container_count: number
          container_type_id: string | null
          custom_container_name: string | null
          custom_container_weight: number | null
          gross_weight: number
          id: string
          operation_item_id: string
          position: number
        }
        Insert: {
          container_count: number
          container_type_id?: string | null
          custom_container_name?: string | null
          custom_container_weight?: number | null
          gross_weight: number
          id?: string
          operation_item_id: string
          position?: number
        }
        Update: {
          container_count?: number
          container_type_id?: string | null
          custom_container_name?: string | null
          custom_container_weight?: number | null
          gross_weight?: number
          id?: string
          operation_item_id?: string
          position?: number
        }
        Relationships: [
          {
            foreignKeyName: "measurements_container_type_id_fkey"
            columns: ["container_type_id"]
            isOneToOne: false
            referencedRelation: "container_types"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "measurements_operation_item_id_fkey"
            columns: ["operation_item_id"]
            isOneToOne: false
            referencedRelation: "operation_items"
            referencedColumns: ["id"]
          },
        ]
      }
      operation_items: {
        Row: {
          id: string
          operation_id: string
          price: number
          product_id: string
          position: number
          variety: string | null
        }
        Insert: {
          id?: string
          operation_id: string
          price: number
          product_id: string
          position?: number
          variety?: string | null
        }
        Update: {
          id?: string
          operation_id?: string
          price?: number
          product_id?: string
          position?: number
          variety?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "operation_items_operation_id_fkey"
            columns: ["operation_id"]
            isOneToOne: false
            referencedRelation: "operations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "operation_items_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
        ]
      }
      measurement_tares: {
        Row: {
          container_count: number
          container_type_id: string | null
          custom_container_name: string | null
          custom_container_weight: number | null
          id: string
          measurement_id: string
          position: number
        }
        Insert: {
          container_count: number
          container_type_id?: string | null
          custom_container_name?: string | null
          custom_container_weight?: number | null
          id?: string
          measurement_id: string
          position: number
        }
        Update: {
          container_count?: number
          container_type_id?: string | null
          custom_container_name?: string | null
          custom_container_weight?: number | null
          id?: string
          measurement_id?: string
          position?: number
        }
        Relationships: [
          {
            foreignKeyName: "measurement_tares_container_type_id_fkey"
            columns: ["container_type_id"]
            isOneToOne: false
            referencedRelation: "container_types"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "measurement_tares_measurement_id_fkey"
            columns: ["measurement_id"]
            isOneToOne: false
            referencedRelation: "measurements"
            referencedColumns: ["id"]
          },
        ]
      }
      operations: {
        Row: {
          client_id: string | null
          client_name: string | null
          comment: string | null
          created_at: string
          id: string
          is_edited: boolean
          owner_id: string
          paid_amount: number
          shift_id: string | null
          total_amount: number
          total_net_weight: number
          type: Database["public"]["Enums"]["operation_type"]
          updated_at: string
        }
        Insert: {
          client_id?: string | null
          client_name?: string | null
          comment?: string | null
          created_at?: string
          id?: string
          is_edited?: boolean
          owner_id?: string
          paid_amount?: number
          shift_id?: string | null
          total_amount: number
          total_net_weight: number
          type: Database["public"]["Enums"]["operation_type"]
          updated_at: string
        }
        Update: {
          client_id?: string | null
          client_name?: string | null
          comment?: string | null
          created_at?: string
          id?: string
          is_edited?: boolean
          owner_id?: string
          paid_amount?: number
          shift_id?: string | null
          total_amount?: number
          total_net_weight?: number
          type?: Database["public"]["Enums"]["operation_type"]
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "operations_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "operations_owner_id_fkey"
            columns: ["owner_id"]
            isOneToOne: false
            referencedRelation: "app_users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "operations_shift_id_fkey"
            columns: ["shift_id"]
            isOneToOne: false
            referencedRelation: "shifts"
            referencedColumns: ["id"]
          },
        ]
      }
      products: {
        Row: {
          archived: boolean
          id: string
          name: string
          owner_id: string | null
        }
        Insert: {
          archived?: boolean
          id?: string
          name: string
          owner_id?: string | null
        }
        Update: {
          archived?: boolean
          id?: string
          name?: string
          owner_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "products_owner_id_fkey"
            columns: ["owner_id"]
            isOneToOne: false
            referencedRelation: "app_users"
            referencedColumns: ["id"]
          },
        ]
      }
      shifts: {
        Row: {
          closed_at: string | null
          closing_note: string | null
          closing_note_seen_at: string | null
          created_at: string
          id: string
          is_edited: boolean
          opened_at: string
          owner_id: string
          updated_at: string
        }
        Insert: {
          closed_at?: string | null
          closing_note?: string | null
          closing_note_seen_at?: string | null
          created_at?: string
          id?: string
          is_edited?: boolean
          opened_at?: string
          owner_id?: string
          updated_at?: string
        }
        Update: {
          closed_at?: string | null
          closing_note?: string | null
          closing_note_seen_at?: string | null
          created_at?: string
          id?: string
          is_edited?: boolean
          opened_at?: string
          owner_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "shifts_owner_id_fkey"
            columns: ["owner_id"]
            isOneToOne: false
            referencedRelation: "app_users"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      acknowledge_shift_reminder: {
        Args: { p_shift_id: string }
        Returns: boolean
      }
      close_shift:
        | {
            Args: never
            Returns: {
              closed_at: string | null
              closing_note: string | null
              closing_note_seen_at: string | null
              created_at: string
              id: string
              is_edited: boolean
              opened_at: string
              owner_id: string
              updated_at: string
            }
            SetofOptions: {
              from: "*"
              to: "shifts"
              isOneToOne: true
              isSetofReturn: false
            }
          }
        | {
            Args: { p_closing_note: string }
            Returns: {
              closed_at: string | null
              closing_note: string | null
              closing_note_seen_at: string | null
              created_at: string
              id: string
              is_edited: boolean
              opened_at: string
              owner_id: string
              updated_at: string
            }
            SetofOptions: {
              from: "*"
              to: "shifts"
              isOneToOne: true
              isSetofReturn: false
            }
          }
      current_app_user_id: { Args: never; Returns: string }
      track_user_activity: {
        Args: { p_event_type: string }
        Returns: undefined
      }
      link_operation_client: {
        Args: { p_client_id: string; p_operation_id: string }
        Returns: {
          client_id: string | null
          client_name: string | null
          comment: string | null
          created_at: string
          id: string
          is_edited: boolean
          owner_id: string
          paid_amount: number
          shift_id: string | null
          total_amount: number
          total_net_weight: number
          type: Database["public"]["Enums"]["operation_type"]
          updated_at: string
        }
        SetofOptions: {
          from: "*"
          to: "operations"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      open_shift: {
        Args: never
        Returns: {
          closed_at: string | null
          closing_note: string | null
          closing_note_seen_at: string | null
          created_at: string
          id: string
          is_edited: boolean
          opened_at: string
          owner_id: string
          updated_at: string
        }
        SetofOptions: {
          from: "*"
          to: "shifts"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      save_operation:
        | {
            Args: { p_payload: Json }
            Returns: {
              client_id: string | null
              client_name: string | null
              comment: string | null
              created_at: string
              id: string
              is_edited: boolean
              owner_id: string
              paid_amount: number
              shift_id: string | null
              total_amount: number
              total_net_weight: number
              type: Database["public"]["Enums"]["operation_type"]
              updated_at: string
            }
            SetofOptions: {
              from: "*"
              to: "operations"
              isOneToOne: true
              isSetofReturn: false
            }
          }
        | {
            Args: { p_outside_shift: boolean; p_payload: Json }
            Returns: {
              client_id: string | null
              client_name: string | null
              comment: string | null
              created_at: string
              id: string
              is_edited: boolean
              owner_id: string
              paid_amount: number
              shift_id: string | null
              total_amount: number
              total_net_weight: number
              type: Database["public"]["Enums"]["operation_type"]
              updated_at: string
            }
            SetofOptions: {
              from: "*"
              to: "operations"
              isOneToOne: true
              isSetofReturn: false
            }
          }
    }
    Enums: {
      container_direction: "in" | "out"
      container_owner: "mine" | "client"
      operation_type: "Purchase" | "Sale"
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
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never,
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
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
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
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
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
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never,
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
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  graphql_public: {
    Enums: {},
  },
  public: {
    Enums: {
      container_direction: ["in", "out"],
      container_owner: ["mine", "client"],
      operation_type: ["Purchase", "Sale"],
    },
  },
} as const
