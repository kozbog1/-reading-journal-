export function splitBookAuthors(value) {
  return String(value || '').split(';').map(name => name.trim()).filter(Boolean);
}

export function authorIdentity(value) {
  return splitBookAuthors(value).map(name => name.normalize('NFC').toLocaleLowerCase('hu-HU').replace(/\s+/g, ' ')).sort().join(';');
}
