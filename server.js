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

// Nodemailer Helper - Using Gmail
// IMPORTANT: You must replace these with your actual credentials
const transporter = nodemailer.createTransport({
    service: 'gmail',
    auth: {
        user: process.env.EMAIL,
        pass: process.env.PASSWORD
    }
});
console.log('Nodemailer configuration loaded:');
console.log(`- EMAIL: ${process.env.EMAIL ? 'Found' : 'MISSING'}`);
console.log(`- PASSWORD: ${process.env.PASSWORD ? 'Found' : 'MISSING'}`);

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
        console.log("\n!!! EMAIL FALLBACK !!!");
        console.log(`To: ${email}`);
        console.log(`Verification Code: ${code}`);
        console.log("!!! FALLBACK END !!!\n");

        res.json({
            success: true,
            message: 'Code generated! Check server console for code (SMTP not configured).'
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
    const { email, productName, priceFormatted } = req.body;
    if (!email) return res.status(400).json({ success: false, message: 'Email is required' });

    try {
        const fromEmail = process.env.EMAIL || 'chilingaryansamvel8@gmail.com';
        await transporter.sendMail({
            from: `"Erevan Shop" <${fromEmail}>`,
            to: email,
            subject: "Purchase Confirmation - Erevan Shop",
            text: `Thank you for your purchase!\n\nYou have successfully bought: ${productName} for ${priceFormatted}.\n\nWe will contact you soon for delivery details.`,
            html: `
                <div style="font-family: Arial, sans-serif; padding: 20px; border: 1px solid #eee; border-radius: 10px;">
                    <h2 style="color: #28a745;">Thank you for your purchase!</h2>
                    <p>You have successfully bought: <b>${productName}</b></p>
                    <p>Price: <b>${priceFormatted}</b></p>
                    <hr>
                    <p style="font-size: 12px; color: #777;">This is a confirmation that your order has been received. We will contact you soon for delivery details.</p>
                </div>
            `,
        });

        res.json({ success: true, message: 'Confirmation sent to your email!' });
    } catch (error) {
        console.error("Error sending email:", error.message);
        console.log("\n!!! PURCHASE FALLBACK !!!");
        console.log(`To: ${email}`);
        console.log(`Product: ${productName}`);
        console.log(`Price: ${priceFormatted}`);
        console.log("!!! FALLBACK END !!!\n");

        res.json({ success: true, message: 'Purchase successful! Check server console for details (SMTP not configured).' });
    }
});

app.listen(port, () => {
    console.log(`Backend server running at http://localhost:${port}`);
});
