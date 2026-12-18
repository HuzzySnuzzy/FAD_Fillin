'use strict';
// Parses multipart form posts. Text fields go to `values`, pictures are checked
// (by their first bytes, not just the name) and written to the submission's folder.

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const busboy = require('busboy');
const config = require('./config');

const MAX_FILES = 20;

function sniff(buf) {
  if (buf.length >= 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return ['image/png', 'png'];
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return ['image/jpeg', 'jpg'];
  if (buf.length >= 6 && /^GIF8[79]a$/.test(buf.subarray(0, 6).toString('latin1'))) return ['image/gif', 'gif'];
  if (buf.length >= 12 && buf.subarray(0, 4).toString('latin1') === 'RIFF' && buf.subarray(8, 12).toString('latin1') === 'WEBP') return ['image/webp', 'webp'];
  return null;
}

// Resolves { values, files: { field: [ { field, original, stored, size, type } ] }, problems }.
// Files are saved into `dir` only once the whole request has been read.
function parse(req, dir) {
  return new Promise((resolve, reject) => {
    let bb;
    try {
      bb = busboy({
        headers: req.headers,
        limits: { fileSize: config.maxUploadMb * 1024 * 1024, files: MAX_FILES, fields: 60, fieldSize: 20_000 },
      });
    } catch (err) {
      return reject(err);
    }
    const values = {};
    const pending = [];
    const problems = [];

    bb.on('field', (name, val) => {
      values[name] = val;
    });

    bb.on('file', (field, stream, info) => {
      const chunks = [];
      let size = 0;
      stream.on('data', (c) => {
        size += c.length;
        chunks.push(c);
      });
      stream.on('limit', () => problems.push(`"${info.filename}" is bigger than ${config.maxUploadMb} MB.`));
      stream.on('end', () => {
        if (!info.filename || size === 0 || stream.truncated) return;
        const buf = Buffer.concat(chunks);
        const kind = sniff(buf);
        if (!kind) {
          problems.push(`"${info.filename}" is not a PNG, JPG, WebP or GIF picture.`);
          return;
        }
        pending.push({ field, original: path.basename(info.filename).slice(0, 120), buf, type: kind[0], ext: kind[1] });
      });
    });

    bb.on('filesLimit', () => problems.push(`At most ${MAX_FILES} pictures per form.`));
    bb.on('error', reject);
    bb.on('close', () => {
      const files = {};
      for (const p of pending) {
        (files[p.field] ||= []).push(p);
      }
      resolve({
        values,
        files,
        problems,
        // Call to write the pictures to disk once the answers have passed validation.
        save: async () => {
          await fs.promises.mkdir(dir, { recursive: true });
          const saved = [];
          for (const p of pending) {
            const stored = `${p.field}-${crypto.randomBytes(5).toString('hex')}.${p.ext}`;
            await fs.promises.writeFile(path.join(dir, stored), p.buf);
            saved.push({ field: p.field, original: p.original, stored, size: p.buf.length, type: p.type });
          }
          return saved;
        },
      });
    });
    req.pipe(bb);
  });
}

module.exports = { parse, sniff };
