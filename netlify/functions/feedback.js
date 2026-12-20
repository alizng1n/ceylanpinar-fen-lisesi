// netlify/functions/feedback.js
// Ana sayfadaki Hata / Oneri Bildir formundan gelen mesajlari Telegram botuna iletir.

const https = require('https');

const TYPE_LABELS = {
    hata: '🐛 Hata Bildirimi',
    oneri: '💡 Özellik Önerisi',
    diger: '💬 Diğer Bildirim'
};

function escapeHtml(str) {
    return String(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');
}

function jsonResponse(statusCode, payload) {
    return {
        statusCode,
        headers: {
            'Content-Type': 'application/json; charset=utf-8',
            'Access-Control-Allow-Origin': '*',
            'Access-Control-Allow-Headers': 'Content-Type',
            'Access-Control-Allow-Methods': 'POST, OPTIONS'
        },
        body: JSON.stringify(payload)
    };
}

function sendTelegramMessage(token, chatId, text) {
    return new Promise((resolve, reject) => {
        const body = JSON.stringify({
            chat_id: chatId,
            text,
            parse_mode: 'HTML',
            disable_web_page_preview: true
        });

        const req = https.request({
            hostname: 'api.telegram.org',
            path: `/bot${token}/sendMessage`,
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Content-Length': Buffer.byteLength(body)
            },
            timeout: 8000
        }, (res) => {
            let data = '';
            res.on('data', (chunk) => { data += chunk; });
            res.on('end', () => {
                if (res.statusCode >= 200 && res.statusCode < 300) {
                    resolve(data);
                } else {
                    reject(new Error(`Telegram API HTTP ${res.statusCode}: ${data}`));
                }
            });
        });

        req.on('error', reject);
        req.on('timeout', () => {
            req.destroy();
            reject(new Error('Telegram API zaman aşımına uğradı'));
        });

        req.write(body);
        req.end();
    });
}

exports.handler = async function (event) {
    if (event.httpMethod === 'OPTIONS') {
        return jsonResponse(204, {});
    }

    if (event.httpMethod !== 'POST') {
        return jsonResponse(405, { error: 'Sadece POST istekleri desteklenir.' });
    }

    const token = process.env.TELEGRAM_BOT_TOKEN;
    const chatId = process.env.TELEGRAM_CHAT_ID;
    if (!token || !chatId) {
        return jsonResponse(500, { error: 'Bildirim servisi henüz yapılandırılmamış.' });
    }

    let data;
    try {
        data = JSON.parse(event.body || '{}');
    } catch (_) {
        return jsonResponse(400, { error: 'Geçersiz istek formatı.' });
    }

    // Honeypot: botlar gizli alani doldurursa sessizce basarili don
    if (data.website) {
        return jsonResponse(200, { ok: true });
    }

    const rawType = typeof data.type === 'string' ? data.type.trim().toLowerCase() : 'diger';
    const typeLabel = TYPE_LABELS[rawType] || TYPE_LABELS.diger;
    const sender = typeof data.name === 'string' ? data.name.trim().slice(0, 120) : '';
    const message = typeof data.message === 'string' ? data.message.trim().slice(0, 2000) : '';
    const pageUrl = typeof data.pageUrl === 'string' ? data.pageUrl.trim().slice(0, 250) : '';

    if (message.length < 3) {
        return jsonResponse(400, { error: 'Lütfen en az 3 karakterlik bir mesaj yazın.' });
    }

    const dateStr = new Date().toLocaleString('tr-TR', { timeZone: 'Europe/Istanbul' });
    const lines = [
        `<b>${typeLabel}</b>`,
        `<b>Gönderen:</b> ${sender ? escapeHtml(sender) : 'Anonim'}`,
        `<b>Tarih:</b> ${escapeHtml(dateStr)}`,
        '',
        escapeHtml(message)
    ];
    if (pageUrl) {
        lines.push('', `<i>Kaynak: ${escapeHtml(pageUrl)}</i>`);
    }

    try {
        await sendTelegramMessage(token, chatId, lines.join('\n'));
        return jsonResponse(200, { ok: true });
    } catch (err) {
        console.error('Telegram send failed:', err);
        return jsonResponse(502, { error: 'Bildirim iletilemedi, lütfen daha sonra tekrar deneyin.' });
    }
};
