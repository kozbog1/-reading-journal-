import { supabase } from '../lib/supabaseClient.js';

export async function listYearWrapped(userId) {
  const { data, error } = await supabase
    .from('year_wrapped')
    .select('year, payload, is_final, generated_at')
    .eq('user_id', userId)
    .order('year', { ascending: false });
  if (error) throw error;
  return data || [];
}

export async function refreshCurrentYearWrapped() {
  const { error } = await supabase.rpc('refresh_year_wrapped_for_user');
  if (error) throw error;
}
