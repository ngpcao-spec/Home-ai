const keyAlgorithm = { name: 'ECDSA', namedCurve: 'P-256' };
const signatureAlgorithm = { name: 'ECDSA', hash: 'SHA-256' };
const encode = value => btoa(String.fromCharCode(...value)).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'');
const decode = value => Uint8Array.from(atob(value.replaceAll('-','+').replaceAll('_','/')), character => character.charCodeAt(0));

export async function generateVapidPair() {
  const pair = await crypto.subtle.generateKey(keyAlgorithm, true, ['sign','verify']);
  const [raw, jwk] = await Promise.all([
    crypto.subtle.exportKey('raw', pair.publicKey),
    crypto.subtle.exportKey('jwk', pair.privateKey),
  ]);
  if (!jwk.d) throw new Error('PUSH_KEY_PAIR');
  return { publicKey: encode(new Uint8Array(raw)), privateKey: jwk.d };
}

export async function validateVapidPair(publicKey, privateKey) {
  if (!/^B[A-Za-z0-9_-]{86}$/.test(publicKey) || !/^[A-Za-z0-9_-]{43}$/.test(privateKey)) {
    throw new Error('PUSH_KEY_PAIR');
  }
  const raw = decode(publicKey);
  const publicJwk = { kty: 'EC', crv: 'P-256', x: encode(raw.subarray(1,33)), y: encode(raw.subarray(33)), ext: true };
  const [signer, verifier] = await Promise.all([
    crypto.subtle.importKey('jwk', { ...publicJwk, d: privateKey }, keyAlgorithm, false, ['sign']),
    crypto.subtle.importKey('jwk', publicJwk, keyAlgorithm, false, ['verify']),
  ]);
  const sample = new TextEncoder().encode('Lam Them Web Push key pair');
  const signature = await crypto.subtle.sign(signatureAlgorithm, signer, sample);
  if (!await crypto.subtle.verify(signatureAlgorithm, verifier, signature, sample)) throw new Error('PUSH_KEY_PAIR');
}
