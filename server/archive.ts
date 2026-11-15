import ZipStream from 'zip-stream';
import { createReadStream, createWriteStream } from 'node:fs';
import { finished, pipeline } from 'node:stream/promises';

export async function writeBundleArchive(entries: { path: string; name: string }[], outputPath: string): Promise<void> {
  const archive = new ZipStream({ forceZip64: true, zlib: { level: 6 } });
  const writing = pipeline(archive, createWriteStream(outputPath));
  // Output can fail while an entry is being read, before awaiting finalization.
  void writing.catch(() => {});
  try {
    for (const entry of entries) {
      const source = createReadStream(entry.path);
      const closed = finished(source);
      void closed.catch(() => {});
      try {
        const appended = new Promise<void>((resolve, reject) => {
          source.once('error', reject);
          archive.entry(source, { name: entry.name }, error => error ? reject(error) : resolve());
        });
        // A failed destination must interrupt an entry even if its callback stalls.
        await Promise.race([appended, writing]);
        await closed;
      } catch (error) {
        source.destroy(error instanceof Error ? error : undefined);
        throw error;
      } finally {
        source.destroy();
        await closed.catch(() => {});
      }
    }
    archive.finalize();
    await writing;
  } finally {
    archive.destroy();
    await writing.catch(() => {});
  }
}
