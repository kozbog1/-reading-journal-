import { supabase } from '../lib/supabaseClient.js';

// Older Supabase schemas may not yet have reading_start_date. Keep new dates
// locally until the migration is applied, while allowing other edits to save.
const startDateKey = id => 'reading-journal-start-date:' + id;
function localStartDate(id, value) {
  try {
    if (value) localStorage.setItem(startDateKey(id), value);
    return localStorage.getItem(startDateKey(id)) || null;
  } catch { return null; }
}
function missingStartColumn(error) {
  return ['PGRST204','42703'].includes(error?.code) && /reading_start_date/.test(error?.message || '');
}
function rowToBook(row) {
  return {
    id: row.id,
    title: row.title,
    author: row.author || '',
    pages: row.pages || 0,
    status: row.status,
    rating: row.rating || 0,
    date: row.date || '',
    note: row.note || '',
    genres: row.genres || [],
    fromTbr: row.from_tbr || false,
    series: row.series || [],
    pagesRead: row.pages_read || 0,
    startDate: row.reading_start_date || localStartDate(row.id),
    plannedMonth: row.planned_month,
    plannedYear: row.planned_year,
    coverPath: row.cover_path || null,
    createdAt: row.created_at ? new Date(row.created_at).getTime() : Date.now()
  };
}

function bookToRow(book, userId) {
  return {
    user_id: userId,
    title: book.title,
    author: book.author || null,
    pages: book.pages || 0,
    status: book.status,
    rating: book.rating || 0,
    date: book.date || null,
    note: book.note || null,
    genres: book.genres || [],
    from_tbr: book.fromTbr || false,
    series: book.series || [],
    pages_read: book.pagesRead || 0,
    reading_start_date: book.startDate || null,
    planned_month: book.plannedMonth || null,
    planned_year: book.plannedYear || null,
    cover_path: book.coverPath || null
  };
}

export async function listBooks(userId) {
  const { data, error } = await supabase
    .from('books')
    .select('*')
    .eq('user_id', userId)
    .order('created_at', { ascending: false });
  if (error) throw error;
  return data.map(rowToBook);
}

async function saveBookRow(row, id = null) {
  const write = payload => {
    const query = supabase.from('books');
    return (id ? query.update(payload).eq('id', id) : query.insert(payload)).select().single();
  };
  let result = await write(row);
  if (missingStartColumn(result.error)) {
    const { reading_start_date, ...compatibleRow } = row;
    result = await write(compatibleRow);
    if (!result.error && result.data && reading_start_date) localStartDate(result.data.id, reading_start_date);
  }
  if (result.error) throw result.error;
  return rowToBook(result.data);
}

export async function insertBook(book, userId) {
  return saveBookRow(bookToRow(book, userId));
}

export async function updateBook(id, book, userId) {
  const row = bookToRow(book, userId);
  row.updated_at = new Date().toISOString();
  return saveBookRow(row, id);
}

export async function deleteBookRow(id) {
  const { error } = await supabase.from('books').delete().eq('id', id);
  if (error) throw error;
}
