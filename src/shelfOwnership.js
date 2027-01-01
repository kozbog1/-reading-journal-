export function isOwnedShelfBook(book) {
  return ['meglévő','tervezem','olvasom','elolvasva'].includes(book.status)
    || (book.status === 'eves_terv' && !book.fromTbr);
}
export function shelfRowStatus(book) {
  if (book.status === 'eves_terv') return book.fromTbr ? 'kivansaglista' : 'eves_terv';
  return book.status === 'tervezem' ? 'meglévő' : book.status;
}
