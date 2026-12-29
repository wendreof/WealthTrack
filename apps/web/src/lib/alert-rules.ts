import { type AlertType } from "./alerts"
import { supabase } from "./supabase"

export type ThresholdAlertType = Exclude<AlertType, "daily_summary">

export interface AlertRuleRow {
  type: AlertType
  threshold: string | number | null
  enabled: boolean
  last_sent_at: string | null
}

export interface AlertRulePayload {
  user_id: string
  type: AlertType
  threshold: string | null
  enabled: boolean
}

export function serializeThreshold(raw: string): string | null {
  const trimmed = raw.trim()
  if (trimmed === "") return null
  const value = Number(trimmed)
  if (!Number.isFinite(value) || value <= 0) return null
  return String(value)
}

export function thresholdForInput(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return ""
  const n = Number(value)
  return Number.isFinite(n) && n > 0 ? String(n) : ""
}

export function alertRulePayload(
  userId: string,
  type: AlertType,
  threshold: string | null,
  enabled: boolean,
): AlertRulePayload {
  return { user_id: userId, type, threshold, enabled }
}

export async function loadAlertRules(): Promise<AlertRuleRow[] | null> {
  if (!supabase) return null
  const { data, error } = await supabase
    .from("alert_rules")
    .select("type,threshold,enabled,last_sent_at")
    .order("type")
  if (error) return null
  return (data ?? []) as AlertRuleRow[]
}

export async function saveAlertRule(payload: AlertRulePayload): Promise<boolean> {
  if (!supabase) return false
  const { error } = await supabase.from("alert_rules").upsert(payload, {
    onConflict: "user_id,type",
  })
  return !error
}
