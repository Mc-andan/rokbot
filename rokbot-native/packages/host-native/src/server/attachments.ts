import fs from 'node:fs';
import path from 'node:path';
import type { HostDatabase } from '../storage/db.js';
import { HttpError, badRequest, forbidden, notFound } from '../util/http.js';
import { sha256Hex, uuid } from '../util/ids.js';

const VIDEO_EXTS = new Set(['mp4', 'mov', 'webm', 'mkv', 'avi', 'm4v', 'mpeg', 'mpg', 'ogv']);
const IMAGE_MIME: Record<string, string> = {
  png: 'image/png',
  webp: 'image/webp',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
};

const MAX_DEFAULT_BYTES = 25 * 1024 * 1024;
const MAX_VIDEO_BYTES = 200 * 1024 * 1024;
const MAX_READ_CHUNK = 4 * 1024 * 1024;
const MAX_CONNECT_ATT_BYTES = 32 * 1024 * 1024;

interface ActiveChunkUpload {
  agentId: string;
  filename: string;
  totalSize: number;
  receivedBytes: number;
  parts: Map<number, Buffer>;
}

export function validateFilename(name: string): string {
  if (
    !name ||
    name.length > 220 ||
    name === '.' ||
    name === '..' ||
    name.includes('/') ||
    name.includes('\\') ||
    /[\x00-\x1f\x7f]/.test(name)
  ) {
    throw badRequest('invalid filename');
  }
  return name;
}

export function mimeForFilename(name: string): string {
  const ext = path.extname(name).toLowerCase().replace(/^\./, '');
  if (IMAGE_MIME[ext]) return IMAGE_MIME[ext]!;
  if (VIDEO_EXTS.has(ext)) return `video/${ext === 'mov' ? 'quicktime' : ext}`;
  if (ext === 'pdf') return 'application/pdf';
  if (ext === 'json') return 'application/json';
  if (ext === 'md' || ext === 'markdown') return 'text/markdown';
  if (ext === 'csv') return 'text/csv';
  if (ext === 'txt' || ext === 'log') return 'text/plain';
  return 'application/octet-stream';
}

export function maxSizeForFilename(name: string): number {
  const ext = path.extname(name).toLowerCase().replace(/^\./, '');
  return VIDEO_EXTS.has(ext) ? MAX_VIDEO_BYTES : MAX_DEFAULT_BYTES;
}

export class AttachmentService {
  private readonly chunkUploads = new Map<string, ActiveChunkUpload>();

  constructor(private readonly db: HostDatabase) {}

  resolveSafeAgentPath(rawPath: string, expectedAgentId?: string): string {
    if (!rawPath || typeof rawPath !== 'string') throw badRequest('missing path');
    if (rawPath.includes('\0')) throw badRequest('invalid path');
    // Check raw segments for `..` before resolving
    const normalizedInput = rawPath.replace(/\\/g, '/');
    if (normalizedInput.split('/').includes('..')) {
      throw forbidden('path traversal forbidden');
    }
    const baseRoot = expectedAgentId
      ? path.resolve(this.db.agentsDir, expectedAgentId)
      : path.resolve(this.db.agentsDir);
    const resolved = path.resolve(rawPath);
    if (!resolved.startsWith(baseRoot + path.sep) && resolved !== baseRoot) {
      throw forbidden('path outside allowed agent data root');
    }
    return resolved;
  }

  uploadSingle(agentId: string, userId: string, filenameRaw: string, bytesBase64: string): { path: string } {
    const filename = validateFilename(filenameRaw);
    const buf = Buffer.from(bytesBase64, 'base64');
    const limit = maxSizeForFilename(filename);
    if (buf.length > limit) {
      throw new HttpError(413, 'attachment exceeds size limit');
    }
    return this.commitBuffer(agentId, userId, filename, buf);
  }

  uploadChunk(params: {
    agentId: string;
    userId: string;
    uploadId: string;
    filename: string;
    offset: number;
    totalSize: number;
    bytesBase64: string;
  }): { committedPath?: string } {
    const filename = validateFilename(params.filename);
    const limit = maxSizeForFilename(filename);
    if (params.totalSize < 0 || params.totalSize > limit) {
      throw new HttpError(413, 'attachment exceeds size limit');
    }
    if (params.offset < 0 || !Number.isInteger(params.offset)) {
      throw badRequest('invalid offset');
    }
    const chunk = Buffer.from(params.bytesBase64, 'base64');
    if (params.offset + chunk.length > params.totalSize) {
      throw badRequest('chunk exceeds totalSize');
    }

    const key = `${params.agentId}:${params.uploadId}`;
    let state = this.chunkUploads.get(key);
    if (!state) {
      state = {
        agentId: params.agentId,
        filename,
        totalSize: params.totalSize,
        receivedBytes: 0,
        parts: new Map(),
      };
      this.chunkUploads.set(key, state);
    } else if (state.totalSize !== params.totalSize || state.filename !== filename) {
      throw badRequest('chunk metadata mismatch');
    }

    if (!state.parts.has(params.offset)) {
      state.receivedBytes += chunk.length;
    } else {
      state.receivedBytes = state.receivedBytes - state.parts.get(params.offset)!.length + chunk.length;
    }
    state.parts.set(params.offset, chunk);

    if (params.offset + chunk.length === params.totalSize && state.receivedBytes >= params.totalSize) {
      // Reassemble ordered by offset
      const orderedOffsets = [...state.parts.keys()].sort((a, b) => a - b);
      const assembled = Buffer.alloc(params.totalSize);
      let cursor = 0;
      for (const off of orderedOffsets) {
        const part = state.parts.get(off)!;
        if (off !== cursor) {
          throw badRequest('incomplete or out-of-order chunk sequence');
        }
        part.copy(assembled, off);
        cursor += part.length;
      }
      this.chunkUploads.delete(key);
      const { path: committedPath } = this.commitBuffer(params.agentId, params.userId, filename, assembled);
      return { committedPath };
    }

    return {};
  }

  private commitBuffer(agentId: string, userId: string, filename: string, buf: Buffer): { path: string } {
    const dir = path.join(this.db.agentsDir, agentId, 'attachments');
    fs.mkdirSync(dir, { recursive: true });
    const stored = `${Date.now()}-${uuid().slice(0, 8)}-${filename}`;
    const absPath = path.join(dir, stored);
    fs.writeFileSync(absPath, buf);
    const mime = mimeForFilename(filename);
    this.db.db
      .prepare(
        `INSERT INTO attachments (id, agent_id, user_id, file_name, file_path, mime_type, size_bytes, sha256, created_at_ms)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(uuid(), agentId, userId, filename, absPath, mime, buf.length, sha256Hex(buf), Date.now());
    return { path: absPath };
  }

  readChunk(agentId: string, rawPath: string, offset = 0, length = 65536): {
    bytesBase64: string;
    totalSize: number;
    mime: string;
  } {
    const resolved = this.resolveSafeAgentPath(rawPath, agentId);
    if (!fs.existsSync(resolved)) throw notFound('attachment not found');
    const stat = fs.statSync(resolved);
    const safeLen = Math.max(0, Math.min(MAX_READ_CHUNK, length));
    const safeOff = Math.max(0, Math.min(stat.size, offset));
    const toRead = Math.min(safeLen, stat.size - safeOff);
    const buf = Buffer.alloc(toRead);
    const fd = fs.openSync(resolved, 'r');
    try {
      if (toRead > 0) fs.readSync(fd, buf, 0, toRead, safeOff);
    } finally {
      fs.closeSync(fd);
    }
    return {
      bytesBase64: buf.toString('base64'),
      totalSize: stat.size,
      mime: mimeForFilename(resolved),
    };
  }

  readImageDataUrl(rawPath: string, enforceImageMime = false): { dataUrl: string } {
    const cleaned = rawPath.startsWith('file://') ? rawPath.slice(7) : rawPath;
    const resolved = this.resolveSafeAgentPath(cleaned);
    if (!fs.existsSync(resolved)) throw notFound('image not found');
    const ext = path.extname(resolved).toLowerCase().replace(/^\./, '');
    const mime = IMAGE_MIME[ext];
    if (enforceImageMime && !mime) {
      throw new HttpError(415, 'unsupported image media type');
    }
    const stat = fs.statSync(resolved);
    if (stat.size > MAX_CONNECT_ATT_BYTES) {
      throw new HttpError(413, 'image exceeds 32 MB limit');
    }
    const buf = fs.readFileSync(resolved);
    return { dataUrl: `data:${mime ?? mimeForFilename(resolved)};base64,${buf.toString('base64')}` };
  }

  readText(agentId: string, rawPath: string, maxBytes = 256 * 1024): { text: string; truncated: boolean } {
    const resolved = this.resolveSafeAgentPath(rawPath, agentId);
    if (!fs.existsSync(resolved)) throw notFound('attachment not found');
    const stat = fs.statSync(resolved);
    const cap = Math.min(stat.size, maxBytes);
    const buf = Buffer.alloc(cap);
    const fd = fs.openSync(resolved, 'r');
    try {
      if (cap > 0) fs.readSync(fd, buf, 0, cap, 0);
    } finally {
      fs.closeSync(fd);
    }
    return { text: buf.toString('utf8'), truncated: stat.size > cap };
  }

  /* --------------------------- Library Files ----------------------------- */

  listLibraryFiles(agentId: string) {
    const rows = this.db.db
      .prepare('SELECT name, rel_path, size_bytes, content_type, updated_at_ms, etag FROM library_files WHERE agent_id = ? ORDER BY name ASC')
      .all(agentId) as Record<string, unknown>[];
    let totalBytes = 0;
    const files = rows.map((r) => {
      const sz = Number(r.size_bytes);
      totalBytes += sz;
      return {
        name: String(r.name),
        path: String(r.rel_path),
        sizeBytes: sz,
        contentType: String(r.content_type),
        updatedAtMs: Number(r.updated_at_ms),
        etag: String(r.etag),
      };
    });
    return { files, totalBytes, canEdit: true };
  }

  saveLibraryFile(agentId: string, fileNameRaw: string, base64: string, contentType?: string) {
    const name = validateFilename(fileNameRaw);
    const buf = Buffer.from(base64, 'base64');
    if (buf.length > 20 * 1024 * 1024) {
      throw new HttpError(413, 'library file exceeds 20 MiB limit');
    }
    const existing = this.listLibraryFiles(agentId);
    const replacing = existing.files.find((f) => f.name === name);
    if (!replacing && existing.files.length >= 100) {
      throw new HttpError(413, 'library file count limit (100) reached');
    }
    const newTotal = existing.totalBytes - (replacing?.sizeBytes ?? 0) + buf.length;
    if (newTotal > 100 * 1024 * 1024) {
      throw new HttpError(413, 'library total size limit (100 MiB) reached');
    }

    const dir = path.join(this.db.agentsDir, agentId, 'library');
    fs.mkdirSync(dir, { recursive: true });
    const absPath = path.join(dir, name);
    fs.writeFileSync(absPath, buf);
    const now = Date.now();
    const etag = sha256Hex(buf).slice(0, 16);
    const ct = contentType || mimeForFilename(name);

    this.db.db
      .prepare(
        `INSERT INTO library_files (id, agent_id, name, rel_path, size_bytes, content_type, etag, updated_at_ms)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(agent_id, name) DO UPDATE SET
           size_bytes = excluded.size_bytes,
           content_type = excluded.content_type,
           etag = excluded.etag,
           updated_at_ms = excluded.updated_at_ms`,
      )
      .run(uuid(), agentId, name, name, buf.length, ct, etag, now);

    return {
      ok: true,
      file: { name, path: name, sizeBytes: buf.length, contentType: ct, updatedAtMs: now, etag },
    };
  }

  readLibraryFile(agentId: string, fileNameRaw: string): { bytes: Buffer; contentType: string; name: string } {
    const name = validateFilename(fileNameRaw);
    const absPath = path.join(this.db.agentsDir, agentId, 'library', name);
    if (!fs.existsSync(absPath)) throw notFound('library file not found');
    const row = this.db.db
      .prepare('SELECT content_type FROM library_files WHERE agent_id = ? AND name = ?')
      .get(agentId, name) as { content_type?: string } | undefined;
    return {
      bytes: fs.readFileSync(absPath),
      contentType: row?.content_type ?? mimeForFilename(name),
      name,
    };
  }

  deleteLibraryFile(agentId: string, fileNameRaw: string): void {
    const name = validateFilename(fileNameRaw);
    const absPath = path.join(this.db.agentsDir, agentId, 'library', name);
    if (fs.existsSync(absPath)) fs.unlinkSync(absPath);
    this.db.db.prepare('DELETE FROM library_files WHERE agent_id = ? AND name = ?').run(agentId, name);
  }
}
