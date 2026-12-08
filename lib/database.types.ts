export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  kaze: {
    Tables: {
      a3_pasos: {
        Row: {
          estado: string
          paso: number
          project_id: string
          rev: number
          ultimo_guardado: string | null
          updated_at: string
          updated_by: string | null
        }
        Insert: {
          estado?: string
          paso: number
          project_id: string
          rev?: number
          ultimo_guardado?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          estado?: string
          paso?: number
          project_id?: string
          rev?: number
          ultimo_guardado?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "a3_pasos_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "a3_pasos_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      action_notes: {
        Row: {
          action_id: string
          autor_id: string | null
          fecha: string
          id: string
          texto: string
        }
        Insert: {
          action_id: string
          autor_id?: string | null
          fecha?: string
          id?: string
          texto: string
        }
        Update: {
          action_id?: string
          autor_id?: string | null
          fecha?: string
          id?: string
          texto?: string
        }
        Relationships: [
          {
            foreignKeyName: "action_notes_action_id_fkey"
            columns: ["action_id"]
            isOneToOne: false
            referencedRelation: "actions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "action_notes_autor_id_fkey"
            columns: ["autor_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      actions: {
        Row: {
          code: string
          contramedida: string | null
          created_at: string
          descripcion: string | null
          estado: string | null
          id: string
          inicio: string | null
          inversion: boolean
          owner_id: string | null
          peso: number | null
          prioridad: string | null
          project_id: string
          titulo: string
          vence: string | null
        }
        Insert: {
          code: string
          contramedida?: string | null
          created_at?: string
          descripcion?: string | null
          estado?: string | null
          id?: string
          inicio?: string | null
          inversion?: boolean
          owner_id?: string | null
          peso?: number | null
          prioridad?: string | null
          project_id: string
          titulo: string
          vence?: string | null
        }
        Update: {
          code?: string
          contramedida?: string | null
          created_at?: string
          descripcion?: string | null
          estado?: string | null
          id?: string
          inicio?: string | null
          inversion?: boolean
          owner_id?: string | null
          peso?: number | null
          prioridad?: string | null
          project_id?: string
          titulo?: string
          vence?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "actions_owner_id_fkey"
            columns: ["owner_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "actions_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
        ]
      }
      actividades: {
        Row: {
          action_id: string
          created_at: string
          fin: string | null
          id: string
          inicio: string | null
          nombre: string
          orden: number
          peso: number | null
          responsable: string | null
        }
        Insert: {
          action_id: string
          created_at?: string
          fin?: string | null
          id?: string
          inicio?: string | null
          nombre: string
          orden: number
          peso?: number | null
          responsable?: string | null
        }
        Update: {
          action_id?: string
          created_at?: string
          fin?: string | null
          id?: string
          inicio?: string | null
          nombre?: string
          orden?: number
          peso?: number | null
          responsable?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "actividades_action_id_fkey"
            columns: ["action_id"]
            isOneToOne: false
            referencedRelation: "actions"
            referencedColumns: ["id"]
          },
        ]
      }
      aprobacion_correos: {
        Row: {
          clave: string
          enviado_at: string | null
          error: string | null
          estado: string
          id: string
          intentos: number
          persona_id: string | null
          proveedor_id: string | null
          reclamado_at: string
          solicitud_id: string
        }
        Insert: {
          clave: string
          enviado_at?: string | null
          error?: string | null
          estado?: string
          id?: string
          intentos?: number
          persona_id?: string | null
          proveedor_id?: string | null
          reclamado_at?: string
          solicitud_id: string
        }
        Update: {
          clave?: string
          enviado_at?: string | null
          error?: string | null
          estado?: string
          id?: string
          intentos?: number
          persona_id?: string | null
          proveedor_id?: string | null
          reclamado_at?: string
          solicitud_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "aprobacion_correos_persona_id_fkey"
            columns: ["persona_id"]
            isOneToOne: false
            referencedRelation: "aprobacion_personas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "aprobacion_correos_solicitud_id_fkey"
            columns: ["solicitud_id"]
            isOneToOne: false
            referencedRelation: "aprobacion_solicitudes"
            referencedColumns: ["id"]
          },
        ]
      }
      aprobacion_intentos: {
        Row: {
          created_at: string
          id: number
          ip_hash: string
          ok: boolean
          solicitud_id: string
        }
        Insert: {
          created_at?: string
          id?: never
          ip_hash: string
          ok: boolean
          solicitud_id: string
        }
        Update: {
          created_at?: string
          id?: never
          ip_hash?: string
          ok?: boolean
          solicitud_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "aprobacion_intentos_solicitud_id_fkey"
            columns: ["solicitud_id"]
            isOneToOne: false
            referencedRelation: "aprobacion_solicitudes"
            referencedColumns: ["id"]
          },
        ]
      }
      aprobacion_personas: {
        Row: {
          area: string | null
          cargo: string | null
          codigo: string
          codigo_hash: string
          comentario: string | null
          contacto_num: number
          correo: string | null
          decision: string
          etapa: string
          id: string
          nombre: string
          orden: number
          registrada_at: string | null
          registrada_por: string | null
          respondida_at: string | null
          solicitud_id: string
          via: string | null
        }
        Insert: {
          area?: string | null
          cargo?: string | null
          codigo: string
          codigo_hash: string
          comentario?: string | null
          contacto_num: number
          correo?: string | null
          decision?: string
          etapa: string
          id?: string
          nombre: string
          orden: number
          registrada_at?: string | null
          registrada_por?: string | null
          respondida_at?: string | null
          solicitud_id: string
          via?: string | null
        }
        Update: {
          area?: string | null
          cargo?: string | null
          codigo?: string
          codigo_hash?: string
          comentario?: string | null
          contacto_num?: number
          correo?: string | null
          decision?: string
          etapa?: string
          id?: string
          nombre?: string
          orden?: number
          registrada_at?: string | null
          registrada_por?: string | null
          respondida_at?: string | null
          solicitud_id?: string
          via?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "aprobacion_personas_registrada_por_fkey"
            columns: ["registrada_por"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "aprobacion_personas_solicitud_id_fkey"
            columns: ["solicitud_id"]
            isOneToOne: false
            referencedRelation: "aprobacion_solicitudes"
            referencedColumns: ["id"]
          },
        ]
      }
      aprobacion_solicitudes: {
        Row: {
          cerrada_at: string | null
          con_vobo: boolean
          diagrama_svg: string | null
          enlace_token: string
          enviada_at: string
          enviada_por: string | null
          estado: string
          fotografia: Json
          id: string
          numero: number
          proceso_id: string
          remitente_correo: string
          remitente_nombre: string
          ronda: number
          version: string
        }
        Insert: {
          cerrada_at?: string | null
          con_vobo: boolean
          diagrama_svg?: string | null
          enlace_token: string
          enviada_at?: string
          enviada_por?: string | null
          estado?: string
          fotografia: Json
          id?: string
          numero: number
          proceso_id: string
          remitente_correo: string
          remitente_nombre: string
          ronda: number
          version: string
        }
        Update: {
          cerrada_at?: string | null
          con_vobo?: boolean
          diagrama_svg?: string | null
          enlace_token?: string
          enviada_at?: string
          enviada_por?: string | null
          estado?: string
          fotografia?: Json
          id?: string
          numero?: number
          proceso_id?: string
          remitente_correo?: string
          remitente_nombre?: string
          ronda?: number
          version?: string
        }
        Relationships: [
          {
            foreignKeyName: "aprobacion_solicitudes_enviada_por_fkey"
            columns: ["enviada_por"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "aprobacion_solicitudes_proceso_id_fkey"
            columns: ["proceso_id"]
            isOneToOne: false
            referencedRelation: "procesos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "aprobacion_solicitudes_proceso_id_fkey"
            columns: ["proceso_id"]
            isOneToOne: false
            referencedRelation: "procesos_lista"
            referencedColumns: ["id"]
          },
        ]
      }
      business_cases: {
        Row: {
          ahorro_bruto_anual: number | null
          capex: number | null
          code: string
          created_at: string
          fecha_limite: string | null
          id: string
          inicio: string | null
          opex_anual: number | null
          project_id: string | null
          tasa: number | null
          titulo: string | null
        }
        Insert: {
          ahorro_bruto_anual?: number | null
          capex?: number | null
          code: string
          created_at?: string
          fecha_limite?: string | null
          id?: string
          inicio?: string | null
          opex_anual?: number | null
          project_id?: string | null
          tasa?: number | null
          titulo?: string | null
        }
        Update: {
          ahorro_bruto_anual?: number | null
          capex?: number | null
          code?: string
          created_at?: string
          fecha_limite?: string | null
          id?: string
          inicio?: string | null
          opex_anual?: number | null
          project_id?: string | null
          tasa?: number | null
          titulo?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "business_cases_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
        ]
      }
      cambios_plan: {
        Row: {
          action_id: string
          actividad_id: string | null
          autor_id: string | null
          autorizo: string
          created_at: string
          fin_anterior: string | null
          fin_nuevo: string | null
          id: string
          motivo: string
          tipo: string
        }
        Insert: {
          action_id: string
          actividad_id?: string | null
          autor_id?: string | null
          autorizo: string
          created_at?: string
          fin_anterior?: string | null
          fin_nuevo?: string | null
          id?: string
          motivo: string
          tipo?: string
        }
        Update: {
          action_id?: string
          actividad_id?: string | null
          autor_id?: string | null
          autorizo?: string
          created_at?: string
          fin_anterior?: string | null
          fin_nuevo?: string | null
          id?: string
          motivo?: string
          tipo?: string
        }
        Relationships: [
          {
            foreignKeyName: "cambios_plan_action_id_fkey"
            columns: ["action_id"]
            isOneToOne: false
            referencedRelation: "actions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cambios_plan_actividad_id_fkey"
            columns: ["actividad_id"]
            isOneToOne: false
            referencedRelation: "actividades"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cambios_plan_autor_id_fkey"
            columns: ["autor_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      clients: {
        Row: {
          created_at: string
          estado: string
          id: string
          iniciales: string | null
          nombre: string
          sector: string | null
        }
        Insert: {
          created_at?: string
          estado?: string
          id?: string
          iniciales?: string | null
          nombre: string
          sector?: string | null
        }
        Update: {
          created_at?: string
          estado?: string
          id?: string
          iniciales?: string | null
          nombre?: string
          sector?: string | null
        }
        Relationships: []
      }
      compromisos: {
        Row: {
          created_at: string
          hecho: boolean
          id: string
          orden: number
          responsable: string | null
          reunion_id: string
          texto: string
        }
        Insert: {
          created_at?: string
          hecho?: boolean
          id?: string
          orden: number
          responsable?: string | null
          reunion_id: string
          texto: string
        }
        Update: {
          created_at?: string
          hecho?: boolean
          id?: string
          orden?: number
          responsable?: string | null
          reunion_id?: string
          texto?: string
        }
        Relationships: [
          {
            foreignKeyName: "compromisos_reunion_id_fkey"
            columns: ["reunion_id"]
            isOneToOne: false
            referencedRelation: "reuniones"
            referencedColumns: ["id"]
          },
        ]
      }
      expenses: {
        Row: {
          business_case_id: string
          concepto: string | null
          created_at: string
          fecha: string
          id: string
          monto: number
          tipo: string | null
        }
        Insert: {
          business_case_id: string
          concepto?: string | null
          created_at?: string
          fecha: string
          id?: string
          monto: number
          tipo?: string | null
        }
        Update: {
          business_case_id?: string
          concepto?: string | null
          created_at?: string
          fecha?: string
          id?: string
          monto?: number
          tipo?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "expenses_business_case_id_fkey"
            columns: ["business_case_id"]
            isOneToOne: false
            referencedRelation: "business_cases"
            referencedColumns: ["id"]
          },
        ]
      }
      kpis: {
        Row: {
          base: number | null
          created_at: string
          descripcion: string | null
          id: string
          mejor_baja: boolean
          meta: number | null
          nombre: string
          project_id: string
          unidad: string | null
        }
        Insert: {
          base?: number | null
          created_at?: string
          descripcion?: string | null
          id?: string
          mejor_baja?: boolean
          meta?: number | null
          nombre: string
          project_id: string
          unidad?: string | null
        }
        Update: {
          base?: number | null
          created_at?: string
          descripcion?: string | null
          id?: string
          mejor_baja?: boolean
          meta?: number | null
          nombre?: string
          project_id?: string
          unidad?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "kpis_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
        ]
      }
      measurements: {
        Row: {
          ahorro: number | null
          created_at: string
          fecha: string
          id: string
          kpi_id: string
          valor: number
        }
        Insert: {
          ahorro?: number | null
          created_at?: string
          fecha: string
          id?: string
          kpi_id: string
          valor: number
        }
        Update: {
          ahorro?: number | null
          created_at?: string
          fecha?: string
          id?: string
          kpi_id?: string
          valor?: number
        }
        Relationships: [
          {
            foreignKeyName: "measurements_kpi_id_fkey"
            columns: ["kpi_id"]
            isOneToOne: false
            referencedRelation: "kpis"
            referencedColumns: ["id"]
          },
        ]
      }
      procesos: {
        Row: {
          client_id: string
          codigo: string | null
          created_at: string
          created_by: string | null
          documento: Json
          id: string
          nombre: string | null
          numero_asis: number
          numero_tobe: number | null
          prefijo: string
          project_id: string | null
          rev: number
          ultimo_guardado: string | null
          updated_at: string
          updated_by: string | null
        }
        Insert: {
          client_id: string
          codigo?: string | null
          created_at?: string
          created_by?: string | null
          documento: Json
          id?: string
          nombre?: string | null
          numero_asis?: number
          numero_tobe?: number | null
          prefijo: string
          project_id?: string | null
          rev?: number
          ultimo_guardado?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          client_id?: string
          codigo?: string | null
          created_at?: string
          created_by?: string | null
          documento?: Json
          id?: string
          nombre?: string | null
          numero_asis?: number
          numero_tobe?: number | null
          prefijo?: string
          project_id?: string | null
          rev?: number
          ultimo_guardado?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "procesos_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "procesos_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "procesos_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "procesos_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      profiles: {
        Row: {
          created_at: string
          id: string
          iniciales: string | null
          nombre: string
          rol: string
        }
        Insert: {
          created_at?: string
          id: string
          iniciales?: string | null
          nombre: string
          rol?: string
        }
        Update: {
          created_at?: string
          id?: string
          iniciales?: string | null
          nombre?: string
          rol?: string
        }
        Relationships: []
      }
      projects: {
        Row: {
          a3_content: Json
          ahorro_anual: number | null
          avance_pasos: number
          client_id: string | null
          code: string
          consultor_id: string | null
          created_at: string
          estado: string | null
          fase: string | null
          fecha_fin: string | null
          fecha_inicio: string | null
          id: string
          lider_id: string | null
          miembros: string[]
          titulo: string
          updated_at: string
        }
        Insert: {
          a3_content?: Json
          ahorro_anual?: number | null
          avance_pasos?: number
          client_id?: string | null
          code: string
          consultor_id?: string | null
          created_at?: string
          estado?: string | null
          fase?: string | null
          fecha_fin?: string | null
          fecha_inicio?: string | null
          id?: string
          lider_id?: string | null
          miembros?: string[]
          titulo: string
          updated_at?: string
        }
        Update: {
          a3_content?: Json
          ahorro_anual?: number | null
          avance_pasos?: number
          client_id?: string | null
          code?: string
          consultor_id?: string | null
          created_at?: string
          estado?: string | null
          fase?: string | null
          fecha_fin?: string | null
          fecha_inicio?: string | null
          id?: string
          lider_id?: string | null
          miembros?: string[]
          titulo?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "projects_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "projects_consultor_id_fkey"
            columns: ["consultor_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "projects_lider_id_fkey"
            columns: ["lider_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      reuniones: {
        Row: {
          created_at: string
          created_by: string | null
          fecha: string
          id: string
          notas: string | null
          project_id: string
          tema: string
        }
        Insert: {
          created_at?: string
          created_by?: string | null
          fecha: string
          id?: string
          notas?: string | null
          project_id: string
          tema: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          fecha?: string
          id?: string
          notas?: string | null
          project_id?: string
          tema?: string
        }
        Relationships: [
          {
            foreignKeyName: "reuniones_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reuniones_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      procesos_lista: {
        Row: {
          a3: string | null
          client_id: string | null
          cliente: string | null
          codigo: string | null
          estado_asis: string | null
          estado_tobe: string | null
          id: string | null
          nombre: string | null
          numero_asis: number | null
          numero_tobe: number | null
          prefijo: string | null
          project_id: string | null
          tiene_solicitudes: boolean | null
          updated_at: string | null
        }
        Relationships: [
          {
            foreignKeyName: "procesos_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "procesos_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Functions: {
      a3_guardar_paso: {
        Args: {
          p_autorizo?: string
          p_contenido: Json
          p_guardado_id: string
          p_motivo?: string
          p_paso: number
          p_project_id: string
          p_rev_esperado: number
          p_tiene_contenido: boolean
        }
        Returns: Json
      }
      a3_marcar_paso: {
        Args: { p_completo: boolean; p_paso: number; p_project_id: string }
        Returns: Json
      }
      a3_rellenar_desde_avance: { Args: never; Returns: number }
      a3_tocar_paso: {
        Args: { p_paso: number; p_project_id: string }
        Returns: string
      }
      aprobacion_correo_reclamar: {
        Args: {
          p_clave: string
          p_forzar: boolean
          p_persona: string
          p_solicitud: string
        }
        Returns: Json
      }
      aprobacion_enviar: {
        Args: {
          p_con_vobo: boolean
          p_enviada_por: string
          p_fotografia: Json
          p_personas: Json
          p_proceso: string
          p_remitente_correo: string
          p_remitente_nombre: string
          p_rev: number
          p_svg: string
          p_token: string
          p_version: string
        }
        Returns: Json
      }
      aprobacion_identificar: {
        Args: { p_codigo_hash: string; p_ip_hash: string; p_token: string }
        Returns: Json
      }
      aprobacion_registrar: {
        Args: {
          p_comentario: string
          p_decision: string
          p_fecha: string
          p_persona: string
          p_registrada_por: string
          p_solicitud: string
          p_via: string
        }
        Returns: string
      }
      aprobacion_retirar: { Args: { p_solicitud: string }; Returns: string }
      crear_version_siguiente: {
        Args: {
          p_proceso: string
          p_rev: number
          p_tobe: Json
          p_version: string
        }
        Returns: Json
      }
      es_miembro: { Args: never; Returns: boolean }
      plan_cambiar_cierre: {
        Args: {
          p_action_id: string
          p_actividad_id?: string
          p_autorizo?: string
          p_fin?: string
          p_motivo?: string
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
  kaze: {
    Enums: {},
  },
} as const

