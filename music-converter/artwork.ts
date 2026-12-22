import { createWriteStream } from "node:fs";
import { type FileHandle, open } from "node:fs/promises";
import { pipeline } from "node:stream/promises";

async function readBytes(file: FileHandle, length: number, position: number | null = null) {
  const buffer = Buffer.alloc(length);
  let offset = 0;
  while (offset < length) {
    const { bytesRead } = await file.read(
      buffer,
      offset,
      length - offset,
      position === null ? null : position + offset,
    );
    if (bytesRead === 0) throw new Error("Unexpected end of audio metadata.");
    offset += bytesRead;
  }
  return buffer;
}

export async function readFlacPictures(source: string): Promise<Buffer[]> {
  const file = await open(source, "r");
  try {
    let position = 0;
    let marker = await readBytes(file, 4, position);
    // Some native FLAC files have an ID3v2 tag before the FLAC marker.
    if (marker.toString("ascii", 0, 3) === "ID3") {
      const id3 = await readBytes(file, 10, position);
      const size = id3.subarray(6).reduce((size, byte) => size * 128 + (byte & 127), 0);
      const hasFooter = id3[3] === 4 && (id3[5] & 16) !== 0;
      position = id3.length + size + (hasFooter ? 10 : 0);
      marker = await readBytes(file, 4, position);
    }
    if (!marker.equals(Buffer.from("fLaC"))) return [];

    const pictures: Buffer[] = [];
    position += marker.length;
    while (true) {
      const header = await readBytes(file, 4, position);
      const length = header.readUIntBE(1, 3);
      position += header.length;
      // FLAC metadata block type 6 is an embedded picture.
      if ((header[0] & 127) === 6) pictures.push(await readBytes(file, length, position));
      if (header[0] & 128) return pictures;
      position += length;
    }
  } finally {
    await file.close();
  }
}

const oggHeaderSize = 27;
const oggChecksumOffset = 22;
const oggSequenceOffset = 18;
const oggGranuleOffset = 6;
const oggFlagsOffset = 5;
const oggSegmentsOffset = 26;
const maxOggSegments = 255;
const maxSegmentSize = 255;
const maxPagePayload = maxOggSegments * maxSegmentSize;

// Ogg uses the non-reflected CRC-32 polynomial with an initial value of zero.
const oggCrcTable = Uint32Array.from({ length: 256 }, (_, value) => {
  let crc = value << 24;
  for (let bit = 0; bit < 8; bit++) {
    crc = (crc << 1) ^ (crc < 0 ? 0x04c11db7 : 0);
  }
  return crc;
});

async function readOggPage(file: FileHandle) {
  const header = await readBytes(file, oggHeaderSize);
  if (header.toString("ascii", 0, 4) !== "OggS") throw new Error("Invalid Ogg page.");
  const segments = await readBytes(file, header[oggSegmentsOffset]);
  const payload = await readBytes(
    file,
    segments.reduce((size, segment) => size + segment, 0),
  );
  return { header, segments, payload };
}

function recalculateOggChecksum(page: Buffer) {
  page.writeUInt32LE(0, oggChecksumOffset);
  let crc = 0;
  for (const byte of page) {
    crc = (crc << 8) ^ oggCrcTable[(crc >>> 24) ^ byte];
  }
  page.writeUInt32LE(crc >>> 0, oggChecksumOffset);
}

function appendPictureComments(tags: Buffer, pictures: Buffer[]): Buffer {
  if (!tags.subarray(0, 8).equals(Buffer.from("OpusTags"))) throw new Error("Missing Opus tags.");
  const countOffset = 12 + tags.readUInt32LE(8); // Skip the signature and vendor string.
  const count = tags.readUInt32LE(countOffset);
  let position = countOffset + 4;
  for (let index = 0; index < count; index++) {
    position += 4 + tags.readUInt32LE(position);
  }
  if (position > tags.length) throw new Error("Truncated Opus tags.");

  const parts = [tags.subarray(0, position)];
  tags.writeUInt32LE(count + pictures.length, countOffset);
  for (const picture of pictures) {
    const comment = Buffer.from(`METADATA_BLOCK_PICTURE=${picture.toString("base64")}`);
    const size = Buffer.alloc(4);
    size.writeUInt32LE(comment.length);
    parts.push(size, comment);
  }
  parts.push(tags.subarray(position)); // Preserve any padding after the comments.
  return Buffer.concat(parts);
}

// FFmpeg writes one Ogg Opus stream for a native FLAC. The OpusHead page and audio
// packets stay intact; only the comment packet and subsequent page numbers change.
async function* opusWithPictures(source: string, pictures: Buffer[]) {
  const file = await open(source, "r");
  try {
    const identification = await readOggPage(file);
    yield Buffer.concat([identification.header, identification.segments, identification.payload]);

    const commentPages: Buffer[] = [];
    let page = await readOggPage(file);
    commentPages.push(page.payload);
    while (page.segments.at(-1) === maxSegmentSize) {
      page = await readOggPage(file);
      commentPages.push(page.payload);
    }

    const tags = appendPictureComments(Buffer.concat(commentPages), pictures);
    let sequence = 1;
    for (let offset = 0; offset <= tags.length; offset += maxPagePayload) {
      const payload = tags.subarray(offset, offset + maxPagePayload);
      const last = payload.length < maxPagePayload;
      const segments = Buffer.alloc(
        Math.floor(payload.length / maxSegmentSize) + Number(last),
        255,
      );
      // Even an exact multiple of 255 bytes needs a (zero-length) end segment.
      if (last) segments[segments.length - 1] = payload.length % maxSegmentSize;
      const header = Buffer.from(page.header);
      header[oggFlagsOffset] = offset === 0 ? 0 : 1;
      header[oggSegmentsOffset] = segments.length;
      header.writeBigInt64LE(last ? 0n : -1n, oggGranuleOffset);
      header.writeUInt32LE(sequence++, oggSequenceOffset);
      const result = Buffer.concat([header, segments, payload]);
      recalculateOggChecksum(result);
      yield result;
    }

    while (true) {
      const { header, segments, payload } = await readOggPage(file);
      const result = Buffer.concat([header, segments, payload]);
      if (header.readUInt32LE(oggSequenceOffset) !== sequence) {
        result.writeUInt32LE(sequence, oggSequenceOffset);
        recalculateOggChecksum(result);
      }
      yield result;
      if (header[oggFlagsOffset] & 4) break;
      sequence++;
    }
  } finally {
    await file.close();
  }
}

export async function embedOpusPictures(source: string, destination: string, pictures: Buffer[]) {
  await pipeline(opusWithPictures(source, pictures), createWriteStream(destination));
}
