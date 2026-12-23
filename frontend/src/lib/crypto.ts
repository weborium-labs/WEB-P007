const hexToBytes = (hex: string) =>
    new Uint8Array(hex.match(/.{1,2}/g)!.map((byte) => parseInt(byte, 16)));

const bytesToBase64 = (bytes: Uint8Array) =>
    btoa(String.fromCharCode(...bytes));

const base64ToBytes = (b64: string) =>
    Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));

const importKey = (hexKey: string) =>
    crypto.subtle.importKey(
        'raw',
        hexToBytes(hexKey),
        { name: 'AES-GCM' },
        false,
        ['encrypt', 'decrypt'],
    );

export async function encryptApiRequest(data: unknown, hexKey: string) {
    const key = await importKey(hexKey);
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const encoded = new TextEncoder().encode(JSON.stringify(data));

    const cipherBuffer = await crypto.subtle.encrypt(
        { name: 'AES-GCM', iv },
        key,
        encoded,
    );

    const combined = new Uint8Array(cipherBuffer);
    const tagStart = combined.length - 16;

    return {
        encrypted: true,
        payload: {
            iv: bytesToBase64(iv),
            tag: bytesToBase64(combined.slice(tagStart)),
            data: bytesToBase64(combined.slice(0, tagStart)),
        },
    };
}

export async function decryptApiResponse<T>(
    payload: { iv: string; tag: string; data: string },
    hexKey: string,
): Promise<T> {
    const key = await importKey(hexKey);
    const iv = base64ToBytes(payload.iv);
    const cipherBytes = base64ToBytes(payload.data);
    const tagBytes = base64ToBytes(payload.tag);

    const combined = new Uint8Array(cipherBytes.length + tagBytes.length);
    combined.set(cipherBytes);
    combined.set(tagBytes, cipherBytes.length);

    const decrypted = await crypto.subtle.decrypt(
        { name: 'AES-GCM', iv },
        key,
        combined,
    );

    return JSON.parse(new TextDecoder().decode(decrypted)) as T;
}