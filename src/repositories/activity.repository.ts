import { supabase } from '../lib/supabase'

export type ActivityEventType =
  | 'app_open'
  | 'shift_open'
  | 'shift_close'
  | 'purchase_saved'
  | 'sale_saved'
  | 'client_created'

export class ActivityRepository {
  async track(eventType: ActivityEventType): Promise<void> {
    try {
      const { error } = await supabase.rpc('track_user_activity', {
        p_event_type: eventType,
      })
      if (error) throw error
    } catch (error) {
      console.warn(`Activity tracking failed: ${eventType}`, error)
    }
  }
}

export const activityRepository = new ActivityRepository()
