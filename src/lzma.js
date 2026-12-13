// LZMA／LZMA2 解碼器：只用來解 7z 的目錄（預設用 LZMA 壓過）和單獨讀一個小設定檔。
// 照 7-Zip 作者 Igor Pavlov 的 LZMA SDK 參考解碼器（LzmaSpec.cpp，public domain）移植。
// 輸出大小事先知道（7z 目錄裡有寫），整個輸出就是字典，不另外配置環狀緩衝區。

const LZ_NUM_STATES = 12;
const LZ_PROB_INIT = 1024;
const LZ_END_POS_MODEL_INDEX = 14;
const LZ_NUM_FULL_DISTANCES = 128;
const LZ_ALIGN_BITS = 4;
const LZ_MATCH_MIN_LEN = 2;

class LzmaError extends Error {}

class RangeDecoder {
  constructor(buf, pos, end) {
    this.buf = buf; this.pos = pos; this.end = end;
    this.range = 0xFFFFFFFF; this.code = 0;
    if (this.byte() !== 0) throw new LzmaError('LZMA 資料開頭不對');
    for (let i = 0; i < 4; i++) this.code = ((this.code << 8) | this.byte()) >>> 0;
    if (this.code === this.range) throw new LzmaError('LZMA 資料不對');
  }
  byte() {
    if (this.pos >= this.end) throw new LzmaError('LZMA 資料提早結束');
    return this.buf[this.pos++];
  }
  normalize() {
    if (this.range < 0x01000000) {
      this.range = (this.range << 8) >>> 0;
      this.code = ((this.code << 8) | this.byte()) >>> 0;
    }
  }
  direct(numBits) {
    let res = 0;
    do {
      this.range >>>= 1;
      this.code = (this.code - this.range) >>> 0;
      const t = 0 - (this.code >>> 31);
      this.code = (this.code + (this.range & t)) >>> 0;
      if (this.code === this.range) throw new LzmaError('LZMA 資料不對');
      this.normalize();
      res = ((res << 1) + (t + 1)) >>> 0;
    } while (--numBits);
    return res;
  }
  bit(probs, i) {
    const v = probs[i];
    const bound = (this.range >>> 11) * v;
    let symbol;
    if (this.code < bound) {
      probs[i] = v + ((2048 - v) >>> 5);
      this.range = bound;
      symbol = 0;
    } else {
      probs[i] = v - (v >>> 5);
      this.code = (this.code - bound) >>> 0;
      this.range = (this.range - bound) >>> 0;
      symbol = 1;
    }
    this.normalize();
    return symbol;
  }
}

const lzProbs = (n) => new Uint16Array(n).fill(LZ_PROB_INIT);

function bitTree(rc, probs, base, numBits) {
  let m = 1;
  for (let i = 0; i < numBits; i++) m = (m << 1) + rc.bit(probs, base + m);
  return m - (1 << numBits);
}
function bitTreeReverse(rc, probs, base, numBits) {
  let m = 1, sym = 0;
  for (let i = 0; i < numBits; i++) {
    const b = rc.bit(probs, base + m);
    m = (m << 1) + b;
    sym |= b << i;
  }
  return sym;
}

class LenDecoder {
  constructor() {
    this.choice = lzProbs(2);
    this.low = lzProbs(16 << 3);
    this.mid = lzProbs(16 << 3);
    this.high = lzProbs(256);
  }
  decode(rc, posState) {
    if (rc.bit(this.choice, 0) === 0) return bitTree(rc, this.low, posState << 3, 3);
    if (rc.bit(this.choice, 1) === 0) return 8 + bitTree(rc, this.mid, posState << 3, 3);
    return 16 + bitTree(rc, this.high, 0, 8);
  }
}

// 一個 LZMA 解碼狀態；out 是整個輸出（也是字典），outPos 是目前寫到哪裡
class LzmaDecoder {
  constructor(out) { this.out = out; this.outPos = 0; this.dictStart = 0; }
  setProps(lc, lp, pb) {
    if (lc > 8 || lp > 4 || pb > 4) throw new LzmaError('LZMA 參數不對');
    this.lc = lc; this.lp = lp; this.pb = pb;
  }
  resetState() {
    this.literal = lzProbs(0x300 << (this.lc + this.lp));
    this.posSlot = lzProbs(4 << 6);
    this.posDecoders = lzProbs(1 + LZ_NUM_FULL_DISTANCES - LZ_END_POS_MODEL_INDEX);
    this.align = lzProbs(1 << LZ_ALIGN_BITS);
    this.isMatch = lzProbs(LZ_NUM_STATES << 4);
    this.isRep = lzProbs(LZ_NUM_STATES);
    this.isRepG0 = lzProbs(LZ_NUM_STATES);
    this.isRepG1 = lzProbs(LZ_NUM_STATES);
    this.isRepG2 = lzProbs(LZ_NUM_STATES);
    this.isRep0Long = lzProbs(LZ_NUM_STATES << 4);
    this.lenDec = new LenDecoder();
    this.repLenDec = new LenDecoder();
    this.state = 0; this.rep0 = 0; this.rep1 = 0; this.rep2 = 0; this.rep3 = 0;
  }
  distance(rc, len) {
    const lenState = Math.min(len, 3);
    const posSlot = bitTree(rc, this.posSlot, lenState << 6, 6);
    if (posSlot < 4) return posSlot;
    const numDirect = (posSlot >>> 1) - 1;
    let dist = ((2 | (posSlot & 1)) << numDirect) >>> 0;
    if (posSlot < LZ_END_POS_MODEL_INDEX) {
      dist += bitTreeReverse(rc, this.posDecoders, dist - posSlot, numDirect);
    } else {
      dist += rc.direct(numDirect - LZ_ALIGN_BITS) << LZ_ALIGN_BITS;
      dist += bitTreeReverse(rc, this.align, 0, LZ_ALIGN_BITS);
    }
    return dist >>> 0;
  }
  // 解到 outPos 等於 limit 為止（LZMA2 的一塊，或整個 LZMA 資料流）
  decode(rc, limit, allowEndMarker) {
    const out = this.out;
    const pbMask = (1 << this.pb) - 1;
    const lpMask = (1 << this.lp) - 1;
    while (this.outPos < limit) {
      const posState = this.outPos & pbMask;
      const st = this.state;
      if (rc.bit(this.isMatch, (st << 4) + posState) === 0) {
        const prev = this.outPos > this.dictStart ? out[this.outPos - 1] : 0;
        const litState = ((this.outPos & lpMask) << this.lc) + (prev >>> (8 - this.lc));
        const base = 0x300 * litState;
        let symbol = 1;
        if (st >= 7) {
          let matchByte = out[this.outPos - this.rep0 - 1];
          do {
            const matchBit = (matchByte >>> 7) & 1;
            matchByte <<= 1;
            const b = rc.bit(this.literal, base + ((1 + matchBit) << 8) + symbol);
            symbol = (symbol << 1) | b;
            if (matchBit !== b) break;
          } while (symbol < 0x100);
        }
        while (symbol < 0x100) symbol = (symbol << 1) | rc.bit(this.literal, base + symbol);
        out[this.outPos++] = symbol - 0x100;
        this.state = st < 4 ? 0 : st < 10 ? st - 3 : st - 6;
        continue;
      }
      let len;
      if (rc.bit(this.isRep, st) !== 0) {
        if (this.outPos === this.dictStart) throw new LzmaError('LZMA 資料不對');
        if (rc.bit(this.isRepG0, st) === 0) {
          if (rc.bit(this.isRep0Long, (st << 4) + posState) === 0) {
            this.state = st < 7 ? 9 : 11;
            out[this.outPos] = out[this.outPos - this.rep0 - 1];
            this.outPos++;
            continue;
          }
        } else {
          let dist;
          if (rc.bit(this.isRepG1, st) === 0) {
            dist = this.rep1;
          } else {
            if (rc.bit(this.isRepG2, st) === 0) {
              dist = this.rep2;
            } else {
              dist = this.rep3; this.rep3 = this.rep2;
            }
            this.rep2 = this.rep1;
          }
          this.rep1 = this.rep0; this.rep0 = dist;
        }
        len = this.repLenDec.decode(rc, posState);
        this.state = st < 7 ? 8 : 11;
      } else {
        this.rep3 = this.rep2; this.rep2 = this.rep1; this.rep1 = this.rep0;
        len = this.lenDec.decode(rc, posState);
        this.state = st < 7 ? 7 : 10;
        this.rep0 = this.distance(rc, len);
        if (this.rep0 === 0xFFFFFFFF) {
          if (allowEndMarker) return;
          throw new LzmaError('LZMA 資料不對');
        }
      }
      len += LZ_MATCH_MIN_LEN;
      if (this.rep0 >= this.outPos - this.dictStart) throw new LzmaError('LZMA 資料不對');
      if (len > limit - this.outPos) throw new LzmaError('LZMA 資料比預期長');
      const from = this.outPos - this.rep0 - 1;
      for (let i = 0; i < len; i++) out[this.outPos + i] = out[from + i];
      this.outPos += len;
    }
  }
}

// 輸出大小上限（呼叫端已經先擋過，這裡再擋一次，避免配置超大記憶體）
const LZ_MAX_OUT = 256 * 1024 * 1024;
function outBuffer(size) {
  if (!Number.isSafeInteger(size) || size < 0 || size > LZ_MAX_OUT) throw new LzmaError('解壓後太大');
  return new Uint8Array(size);
}

// 7z 的 LZMA：props 5 位元組（第 1 個是 lc/lp/pb，後 4 個是字典大小），輸出 unpackSize 位元組
export function lzmaDecode(props, input, unpackSize) {
  if (!props || props.length < 5) throw new LzmaError('LZMA 參數不對');
  let d = props[0];
  if (d >= 9 * 5 * 5) throw new LzmaError('LZMA 參數不對');
  const lc = d % 9; d = (d / 9) | 0;
  const lp = d % 5, pb = (d / 5) | 0;
  const out = outBuffer(unpackSize);
  const dec = new LzmaDecoder(out);
  dec.setProps(lc, lp, pb);
  dec.resetState();
  const rc = new RangeDecoder(input, 0, input.length);
  dec.decode(rc, unpackSize, true);
  if (dec.outPos !== unpackSize) throw new LzmaError('LZMA 資料提早結束');
  return out;
}

// 7z 的 LZMA2：一塊一塊解（每塊開頭的控制位元組說明這塊怎麼解）
export function lzma2Decode(input, unpackSize) {
  const out = outBuffer(unpackSize);
  const dec = new LzmaDecoder(out);
  let pos = 0, needProps = true, needDictReset = true, needState = true;
  for (;;) {
    if (pos >= input.length) throw new LzmaError('LZMA2 資料提早結束');
    const control = input[pos++];
    if (control === 0x00) break;
    if (control === 0x01 || control === 0x02) {
      if (control === 0x01) { dec.dictStart = dec.outPos; needDictReset = false; } else if (needDictReset) throw new LzmaError('LZMA2 資料不對');
      if (pos + 2 > input.length) throw new LzmaError('LZMA2 資料提早結束');
      const size = ((input[pos] << 8) | input[pos + 1]) + 1; pos += 2;
      if (pos + size > input.length || dec.outPos + size > unpackSize) throw new LzmaError('LZMA2 資料不對');
      out.set(input.subarray(pos, pos + size), dec.outPos);
      dec.outPos += size; pos += size;
      needState = true; // 不壓縮的一塊之後，下一塊 LZMA 要重設狀態（照參考解碼器）
      continue;
    }
    if (control < 0x80) throw new LzmaError('LZMA2 資料不對');
    if (pos + 4 > input.length) throw new LzmaError('LZMA2 資料提早結束');
    const unpacked = ((control & 0x1F) << 16) + (input[pos] << 8) + input[pos + 1] + 1;
    const packed = (input[pos + 2] << 8) + input[pos + 3] + 1;
    pos += 4;
    const mode = (control >>> 5) & 3;
    if (mode === 3) { dec.dictStart = dec.outPos; needDictReset = false; } else if (needDictReset) throw new LzmaError('LZMA2 資料不對');
    if (mode >= 2) {
      if (pos >= input.length) throw new LzmaError('LZMA2 資料提早結束');
      const p = input[pos++];
      if (p >= 9 * 5 * 5) throw new LzmaError('LZMA2 參數不對');
      const lc = p % 9, rest = (p / 9) | 0;
      const lp = rest % 5, pb = (rest / 5) | 0;
      if (lc + lp > 4) throw new LzmaError('LZMA2 參數不對');
      dec.setProps(lc, lp, pb);
      needProps = false;
    } else if (needProps) throw new LzmaError('LZMA2 資料不對');
    if (mode >= 1) { dec.resetState(); needState = false; } else if (needState) throw new LzmaError('LZMA2 資料不對');
    if (pos + packed > input.length || dec.outPos + unpacked > unpackSize) throw new LzmaError('LZMA2 資料不對');
    const rc = new RangeDecoder(input, pos, pos + packed);
    dec.decode(rc, dec.outPos + unpacked, false);
    pos += packed;
  }
  if (dec.outPos !== unpackSize) throw new LzmaError('LZMA2 資料提早結束');
  return out;
}
