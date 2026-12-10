(function (root) {
  'use strict';

  // A binary plist ends with an object offset table followed by a 32-byte trailer.
  // The game stores its progress in a single value of the root dictionary.
  function binarySaveValue(bytes) {
    const invalid = () => { throw new Error('The binary property list is incomplete or invalid.'); };
    const trailer = bytes.length - 32;
    if (trailer <= 8 || !Array.from('bplist00').every((ch,i) => bytes[i] === ch.charCodeAt(0))) invalid();

    function integer(start, width, limit) {
      if (width < 1 || width > 8 || start + width > limit) invalid();
      let value = 0;
      for (let i = start; i < start + width; i++) value = value * 256 + bytes[i];
      if (!Number.isSafeInteger(value)) invalid();
      return value;
    }

    const offsetWidth = bytes[trailer + 6], refWidth = bytes[trailer + 7];
    const objectCount = integer(trailer + 8, 8, bytes.length);
    const rootId = integer(trailer + 16, 8, bytes.length);
    const table = integer(trailer + 24, 8, bytes.length);
    if (offsetWidth < 1 || offsetWidth > 8 || refWidth < 1 || refWidth > 8 ||
        table <= 8 || table >= trailer || objectCount !== (trailer - table) / offsetWidth) invalid();

    function objectOffset(id) {
      if (id >= objectCount) invalid();
      const offset = integer(table + id * offsetWidth, offsetWidth, trailer);
      if (offset < 8 || offset >= table) invalid();
      return offset;
    }

    // A low nibble of 15 is followed by an integer object holding the actual count.
    function contents(offset, itemWidth) {
      let count = bytes[offset] & 15, start = offset + 1;
      if (count === 15) {
        const marker = bytes[start++];
        if (marker < 0x10 || marker > 0x13) invalid();
        const width = 2 ** (marker & 15);
        count = integer(start, width, table);
        start += width;
      }
      if (count > Math.floor((table - start) / itemWidth)) invalid();
      return {start, count};
    }

    const ascii = new TextDecoder('utf-8', {fatal:true, ignoreBOM:true});
    const unicode = new TextDecoder('utf-16be', {fatal:true, ignoreBOM:true});
    function string(offset, key) {
      const type = bytes[offset] >> 4;
      if (type !== 5 && type !== 6) invalid();
      const width = type === 6 ? 2 : 1;
      const {start, count} = contents(offset, width);
      // A Unity preference name here is NewUserData, optionally with a decimal hash.
      // Skip unrelated long keys without allocating strings for them.
      if (key && (count < 11 || count > 32)) return '';
      return (type === 6 ? unicode : ascii).decode(bytes.subarray(start, start + count * width));
    }

    const dict = objectOffset(rootId);
    if ((bytes[dict] >> 4) !== 13) throw new Error('Choose an Idle Hero TD preferences dictionary.');
    // The root dictionary holds all key references first, then their paired value references.
    const {start, count} = contents(dict, 2 * refWidth);
    const values = start + count * refWidth;
    let savedOffset;
    for (let i = 0; i < count; i++) {
      const keyOffset = objectOffset(integer(start + i * refWidth, refWidth, table));
      const valueOffset = objectOffset(integer(values + i * refWidth, refWidth, table));
      if (!/^NewUserData(?:_h\d+)?$/i.test(string(keyOffset, true))) continue;
      if (savedOffset !== undefined) throw new Error('The property list contains more than one game save.');
      savedOffset = valueOffset;
    }
    if (savedOffset === undefined) throw new Error('This property list does not contain the Idle Hero TD game save.');
    const type = bytes[savedOffset] >> 4;
    if (type === 5 || type === 6) return string(savedOffset, false);
    if (type !== 4) throw new Error('The game save in this property list must be data or a string.');
    const data = contents(savedOffset, 1);
    return bytes.subarray(data.start, data.start + data.count);
  }

  root.IdleHeroPlist = Object.freeze({binarySaveValue});
})(typeof window !== 'undefined' ? window : globalThis);
