declare module 'zip-stream' {
  import { Readable, Transform } from 'node:stream';
  import type { ZlibOptions } from 'node:zlib';

  export default class ZipStream extends Transform {
    constructor(options?: { forceZip64?: boolean; zlib?: ZlibOptions });
    entry(source: Readable, data: { name: string }, callback: (error?: Error | null) => void): this | undefined;
    finalize(): void;
  }
}
