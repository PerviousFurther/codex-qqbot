import { lstat, readdir, realpath, open } from 'node:fs/promises';
import { constants } from 'node:fs';
import { join, resolve } from 'node:path';
import { MAX_IMAGE_BYTES, imageType } from './image-policy.mjs';
import { SerialQueue } from './serial-queue.mjs';

// Import only new native outputs from this thread and turn. No model-supplied
// paths, historical directory recovery, or automatic chat delivery.
export class GeneratedImages {
  static async begin(home, threadId, publish) {
    if (!/^[a-f0-9-]{36}$/.test(threadId)) throw new Error('GENERATED_IMAGE_THREAD_INVALID');
    const images = new GeneratedImages();
    images.directory = join(resolve(home), 'generated_images', threadId);
    images.publish = publish; images.queue = new SerialQueue(); images.imported = new Map();
    images.initial = new Set(await images.names());
    return images;
  }
  async names() {
    try {
      if (await realpath(this.directory) !== this.directory || !(await lstat(this.directory)).isDirectory())
        throw new Error('GENERATED_IMAGE_PATH_INVALID');
      return (await readdir(this.directory)).filter(name => /^[a-zA-Z0-9_-]{1,160}\.(?:png|jpe?g|gif|webp)$/i.test(name));
    } catch (error) { if (error.code === 'ENOENT') return []; throw error; }
  }
  import(check, signal) {
    return this.queue.run(async () => {
      const assets = [];
      for (const name of await this.names()) {
        if (this.initial.has(name)) continue;
        await check(); signal?.throwIfAborted();
        if (this.imported.has(name)) { assets.push(this.imported.get(name)); continue; }
        const file = await open(join(this.directory, name), constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
        try {
          const before = await file.stat();
          if (!before.isFile() || before.nlink !== 1
            || await realpath(`/proc/self/fd/${file.fd}`) !== join(this.directory, name)) throw new Error('GENERATED_IMAGE_PATH_INVALID');
          if (!before.size || before.size > MAX_IMAGE_BYTES) throw new Error('IMAGE_TOO_LARGE');
          // Bound reads even if a producer changes the file after stat.
          const bytes = Buffer.alloc(before.size + 1);
          let size = 0;
          while (size < bytes.length) {
            signal?.throwIfAborted();
            const read = await file.read(bytes, size, bytes.length - size, size);
            if (!read.bytesRead) break;
            size += read.bytesRead;
          }
          const after = await file.stat();
          if (size !== before.size || before.size !== after.size || before.mtimeMs !== after.mtimeMs
            || await realpath(this.directory) !== this.directory) throw new Error('GENERATED_IMAGE_CHANGED');
          const image = bytes.subarray(0, size); imageType(image);
          await check(); signal?.throwIfAborted();
          const asset = await this.publish(image, check);
          this.imported.set(name, asset); assets.push(asset);
          await check(); signal?.throwIfAborted();
        } finally { await file.close(); }
      }
      await check(); signal?.throwIfAborted();
      return { assets };
    });
  }
}
