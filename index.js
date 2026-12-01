require('dotenv').config();
const { default: makeWASocket, useMultiFileAuthState, DisconnectReason, downloadMediaMessage } = require('@whiskeysockets/baileys');
const { GoogleGenAI } = require('@google/genai');
const express = require('express');
const QRCode = require('qrcode');
const pino = require('pino');

const app = express();
const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });

let qrCodeData = '';
let botStatus = 'Menghubungkan...';

// Web Dashboard untuk kontrol lewat APK PENNYWISE PROJECT
app.use(express.static('public'));
app.get('/api/status', (req, res) => {
    res.json({ status: botStatus, qr: qrCodeData });
});

async function startBot() {
    const { state, saveCreds } = await useMultiFileAuthState('auth_info');
    const sock = makeWASocket({
        auth: state,
        logger: pino({ level: 'silent' }),
        printQRInTerminal: true
    });

    sock.ev.on('creds.update', saveCreds);

    sock.ev.on('connection.update', async (update) => {
        const { connection, lastDisconnect, qr } = update;
        if (qr) {
            qrCodeData = await QRCode.toDataURL(qr);
            botStatus = 'Menunggu Scan QR';
        }
        if (connection === 'close') {
            const shouldReconnect = lastDisconnect?.error?.output?.statusCode !== DisconnectReason.loggedOut;
            botStatus = 'Terputus. Menghubungkan ulang...';
            if (shouldReconnect) startBot();
        } else if (connection === 'open') {
            qrCodeData = '';
            botStatus = 'Terhubung & Aktif!';
            console.log('✅ PENNYWISE PROJECT WhatsApp Bot Aktif!');
        }
    });

    sock.ev.on('messages.upsert', async ({ messages }) => {
        const msg = messages[0];
        if (!msg.message || msg.key.fromMe) return;

        const from = msg.key.remoteJid;
        const type = Object.keys(msg.message)[0];
        const body = type === 'conversation' ? msg.message.conversation :
                     type === 'extendedTextMessage' ? msg.message.extendedTextMessage.text :
                     type === 'imageMessage' ? msg.message.imageMessage.caption : '';

        const prefix = '!';
        if (!body.startsWith(prefix)) return;

        const args = body.slice(prefix.length).trim().split(/ +/);
        const command = args.shift().toLowerCase();
        const text = args.join(' ');

        const reply = (teks) => sock.sendMessage(from, { text: teks }, { quoted: msg });

        try {
            switch (command) {
                case 'menu':
                case 'help':
                    await reply(`🎈 *${process.env.BOT_NAME} MENU* 🎈\n\n` +
                        `1. *!ai <pertanyaan>* - Tanya jawab AI Gemini\n` +
                        `2. *!ringkas <teks>* - Ringkas teks panjang\n` +
                        `3. *!translate <bahasa> | <teks>* - Terjemahkan bahasa\n` +
                        `4. *!koding <bahasa> | <soal>* - Buat/perbaiki kode\n` +
                        `5. *!vision* (Kirim gambar + caption !vision) - Analisis gambar dengan Gemini\n` +
                        `6. *!ping* - Cek status server`);
                    break;

                case 'ping':
                    await reply('🏓 Pong! PENNYWISE PROJECT berjalan lancar.');
                    break;

                case 'ai':
                    if (!text) return reply('Contoh: !ai Jelaskan cara kerja lubang hitam');
                    const resAi = await ai.models.generateContent({
                        model: 'gemini-2.5-flash',
                        contents: text
                    });
                    await reply(resAi.text);
                    break;

                case 'ringkas':
                    if (!text) return reply('Contoh: !ringkas <tempel teks panjang di sini>');
                    const resSum = await ai.models.generateContent({
                        model: 'gemini-2.5-flash',
                        contents: `Ringkas teks berikut menjadi poin-poin penting yang singkat dan jelas:\n\n${text}`
                    });
                    await reply(resSum.text);
                    break;

                case 'translate':
                    const [lang, ...toTranslate] = text.split('|');
                    if (!lang || toTranslate.length === 0) return reply('Format: !translate Inggris | Halo apa kabar?');
                    const resTrans = await ai.models.generateContent({
                        model: 'gemini-2.5-flash',
                        contents: `Terjemahkan teks berikut ke bahasa ${lang.trim()} secara natural:\n\n${toTranslate.join('|').trim()}`
                    });
                    await reply(resTrans.text);
                    break;

                case 'koding':
                    if (!text) return reply('Format: !koding Python | Buat fungsi cek bilangan prima');
                    const resCode = await ai.models.generateContent({
                        model: 'gemini-2.5-flash',
                        contents: `Tuliskan kode bersih dan penjelasan singkat untuk permintaan berikut:\n\n${text}`
                    });
                    await reply(resCode.text);
                    break;

                case 'vision':
                    if (type !== 'imageMessage') return reply('Kirim gambar dengan caption *!vision <pertanyaan>*');
                    const buffer = await downloadMediaMessage(msg, 'buffer', {});
                    const promptVision = text || 'Jelaskan apa yang ada di dalam gambar ini secara detail.';
                    const resVision = await ai.models.generateContent({
                        model: 'gemini-2.5-flash',
                        contents: [
                            promptVision,
                            { inlineData: { data: buffer.toString('base64'), mimeType: 'image/jpeg' } }
                        ]
                    });
                    await reply(resVision.text);
                    break;
            }
        } catch (err) {
            console.error(err);
            await reply('❌ Terjadi kesalahan saat memproses permintaan Gemini.');
        }
    });
}

app.listen(process.env.PORT || 3000, () => {
    console.log(`🌐 PENNYWISE PROJECT Dashboard berjalan di http://localhost:${process.env.PORT || 3000}`);
    startBot();
});
