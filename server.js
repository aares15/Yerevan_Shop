const express = require('express');
require('dotenv').config();
const path = require('path');
const nodemailer = require('nodemailer');
const cors = require('cors');
const bodyParser = require('body-parser');
const { kv: vercelKv } = require('@vercel/kv'); // Vercel KV

// Local KV Fallback for testing without credentials
const localKv = {
    data: {},
    async set(key, value, options) { this.data[key] = value; },
    async get(key) { return this.data[key]; },
    async del(key) { delete this.data[key]; },
    async lpush(key, value) {
        if (!this.data[key]) this.data[key] = [];
        this.data[key].unshift(value);
    }
};

const kv = process.env.KV_URL ? vercelKv : localKv;
if (!process.env.KV_URL) console.log("Using LOCAL in-memory KV fallback (No KV_URL found)");

const app = express();
const port = 4000;

app.use(cors());
app.use(bodyParser.json());
app.use(express.static(__dirname)); // Serve static files (index.html, script.js, images)

// Explicitly serve index.html for root path to ensure Vercel handles it correctly
app.get('/', (req, res) => {
    res.sendFile(path.join(__dirname, 'index.html'));
});

// Nodemailer Helper - Using Google OAuth 2.0
const oauth2Client = new (require('googleapis').google.auth.OAuth2)(
    process.env.GOOGLE_CLIENT_ID,
    process.env.GOOGLE_CLIENT_SECRET,
    "https://developers.google.com/oauthplayground"
);

oauth2Client.setCredentials({
    refresh_token: process.env.GOOGLE_REFRESH_TOKEN
});

const transporter = nodemailer.createTransport({
    service: 'gmail',
    auth: {
        type: 'OAuth2',
        user: process.env.EMAIL,
        clientId: process.env.GOOGLE_CLIENT_ID,
        clientSecret: process.env.GOOGLE_CLIENT_SECRET,
        refreshToken: process.env.GOOGLE_REFRESH_TOKEN,
    }
});

console.log('Nodemailer configuration loaded (OAuth 2.0):');
console.log(`- EMAIL: ${process.env.EMAIL}`);
console.log(`- CLIENT_ID: ${process.env.GOOGLE_CLIENT_ID ? 'Found' : 'MISSING'}`);
console.log(`- CLIENT_SECRET: ${process.env.GOOGLE_CLIENT_SECRET ? 'Found' : 'MISSING'}`);
console.log(`- REFRESH_TOKEN: ${process.env.GOOGLE_REFRESH_TOKEN ? 'Found' : 'MISSING'}`);

// Verify connection configuration
transporter.verify(function (error, success) {
    if (error) {
        console.error("Transporter Verification Error:", error.message);
    } else {
        console.log("Transporter is ready to take messages");
    }
});

app.post('/register', async (req, res) => {
    const { email, name } = req.body;
    if (!email) {
        return res.status(400).json({ success: false, message: 'Email is required' });
    }

    const code = Math.floor(1000 + Math.random() * 9000).toString();

    // Store verification code in KV with 5 minute expiration
    try {
        await kv.set(`verify:${email}`, { code, name }, { ex: 300 });
    } catch (err) {
        console.error("KV Error:", err);
        return res.status(500).json({ success: false, message: 'Database error' });
    }

    console.log(`\n==================================================`);
    console.log(`Generated verification code for ${email}: ${code}`);
    console.log(`==================================================\n`);

    // Send Email
    try {
        const fromEmail = process.env.EMAIL || 'YOUR_EMAIL@gmail.com';
        const info = await transporter.sendMail({
            from: `"Erevan Shop" <${fromEmail}>`,
            to: email,
            subject: "Your Verification Code",
            text: `Hello ${name || 'User'},\n\nYour verification code is: ${code}\n\nThank you for registering!`,
            html: `<b>Hello ${name || 'User'},</b><br>Your verification code is: <b>${code}</b><br><br>Thank you for registering!`,
        });

        console.log("Message sent: %s", info.messageId);

        res.json({
            success: true,
            message: 'Code sent to your email!'
        });

    } catch (error) {
        console.error("Error sending email:", error.message);
        console.error(error); // More detailed error log

        res.status(500).json({
            success: false,
            message: 'Error sending verification email: ' + error.message
        });
    }
});

app.post('/verify', async (req, res) => {
    const { email, code } = req.body;

    try {
        // Retrieve code from KV
        const record = await kv.get(`verify:${email}`);

        if (record && record.code === code) {
            await kv.del(`verify:${email}`); // Invalidate code

            // Save user to KV list 'users'
            const newUser = {
                id: Date.now(),
                name: record.name,
                email: email,
                joined: new Date().toISOString()
            };

            await kv.lpush('users', newUser);

            console.log(`User registered and saved: ${email}`);
            res.json({ success: true, message: 'Verified successfully!' });
        } else {
            res.status(400).json({ success: false, message: 'Invalid code or expired' });
        }
    } catch (err) {
        console.error("KV Error:", err);
        res.status(500).json({ success: false, message: 'Database error' });
    }
});

app.post('/purchase', async (req, res) => {
    console.log('\n--- NEW PURCHASE REQUEST ---');
    console.log('Body:', JSON.stringify(req.body, null, 2));

    const { email, productName, priceFormatted, cart } = req.body;
    if (!email) return res.status(400).json({ success: false, message: 'Email is required' });

    try {
        const fromEmail = process.env.EMAIL || 'chilingaryansamvel8@gmail.com';

        let itemsHtml = '';
        if (cart && cart.length > 0) {
            itemsHtml = `
                <table style="width: 100%; border-collapse: collapse; margin-top: 20px;">
                    <thead>
                        <tr style="background-color: #f8f9fa;">
                            <th style="padding: 10px; border: 1px solid #dee2e6; text-align: left;">Product</th>
                            <th style="padding: 10px; border: 1px solid #dee2e6; text-align: center;">Qty</th>
                            <th style="padding: 10px; border: 1px solid #dee2e6; text-align: right;">Price</th>
                        </tr>
                    </thead>
                    <tbody>
                        ${cart.map(item => `
                            <tr>
                                <td style="padding: 10px; border: 1px solid #dee2e6;">${item.name}</td>
                                <td style="padding: 10px; border: 1px solid #dee2e6; text-align: center;">${item.qty}</td>
                                <td style="padding: 10px; border: 1px solid #dee2e6; text-align: right;">${item.price * item.qty * 390}֏</td>
                            </tr>
                        `).join('')}
                    </tbody>
                    <tfoot>
                        <tr style="font-weight: bold;">
                            <td colspan="2" style="padding: 10px; border: 1px solid #dee2e6; text-align: right;">Total</td>
                            <td style="padding: 10px; border: 1px solid #dee2e6; text-align: right;">${priceFormatted}</td>
                        </tr>
                    </tfoot>
                </table>
            `;
        } else {
            itemsHtml = `<p>You have successfully bought: <b>${productName}</b></p><p>Total Price: <b>${priceFormatted}</b></p>`;
        }

        await transporter.sendMail({
            from: `"Erevan Shop" <${fromEmail}>`,
            to: email,
            subject: "Purchase Confirmation - Erevan Shop",
            text: `Thank you for your purchase!\n\n${productName ? `Item: ${productName}\n` : ''}Total: ${priceFormatted}.\n\nWe will contact you soon for delivery details.`,
            html: `
                <div style="font-family: Arial, sans-serif; padding: 20px; border: 1px solid #eee; border-radius: 10px; max-width: 600px; margin: auto;">
                    <h2 style="color: #28a745; text-align: center;">Thank you for your purchase!</h2>
                    <p>Hello,</p>
                    <p>We've received your order and are processing it now. Here are your purchase details:</p>
                    ${itemsHtml}
                    <hr style="border: 0; border-top: 1px solid #eee; margin: 20px 0;">
                    <p style="font-size: 14px; color: #555;">We will contact you soon at this email address for delivery details.</p>
                    <p style="font-size: 12px; color: #777; text-align: center;">Thank you for choosing Erevan Shop!</p>
                </div>
            `,
        });

        res.json({ success: true, message: 'Confirmation sent to your email!' });
    } catch (error) {
        console.error("Error sending email:", error.message);
        console.error(error); // More detailed error log

        res.status(500).json({
            success: false,
            message: 'Error sending purchase confirmation: ' + error.message
        });
    }
});

app.listen(port, () => {
    console.log(`Backend server running at http://localhost:${port}`);
});
