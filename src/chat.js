// Shared conversation helpers used by the public chat widget, contact form,
// bookings and the admin inbox.
const crypto = require('crypto');
const { db } = require('./db');

function newToken() { return crypto.randomBytes(18).toString('base64url'); }

function createConversation({ name, email, channel = 'chat' }) {
  const token = newToken();
  const r = db.prepare('INSERT INTO conversations(token, name, email, channel) VALUES(?, ?, ?, ?)')
    .run(token, name || null, email || null, channel);
  return { id: Number(r.lastInsertRowid), token };
}

function addMessage(conversationId, role, content) {
  const r = db.prepare('INSERT INTO messages(conversation_id, role, content) VALUES(?, ?, ?)')
    .run(conversationId, role, String(content).slice(0, 8000));
  const unread = role === 'user' ? 1 : 0;
  db.prepare(`UPDATE conversations SET updated_at = CURRENT_TIMESTAMP${unread ? ', unread = unread + 1' : ''} WHERE id = ?`)
    .run(conversationId);
  return Number(r.lastInsertRowid);
}

function byToken(token) {
  return token ? db.prepare('SELECT * FROM conversations WHERE token = ?').get(String(token)) : null;
}

module.exports = { createConversation, addMessage, byToken, newToken };
