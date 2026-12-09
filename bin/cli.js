#!/usr/bin/env node
"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const commander_1 = require("commander");
const index_js_1 = __importDefault(require("../dist/index.js"));
const dotenv = __importStar(require("dotenv"));
const fs_1 = require("fs");
const path_1 = require("path");
dotenv.config();
const program = new commander_1.Command();
// Load package.json for version
const packageJson = JSON.parse((0, fs_1.readFileSync)((0, path_1.resolve)(__dirname, '../package.json'), 'utf-8'));
program
    .name('mpesa-cli')
    .description('Adams MPesa SDK CLI - Test and interact with MPesa API from command line')
    .version(packageJson.version);
function parsePositiveIntegerAmount(raw) {
    const trimmed = String(raw ?? '').trim();
    if (!/^\d+$/.test(trimmed)) {
        console.error(`❌ Error: Invalid amount "${raw}". Amount must be a positive whole number.`);
        process.exit(1);
    }
    const parsed = parseInt(trimmed, 10);
    if (!Number.isFinite(parsed) || parsed <= 0) {
        console.error(`❌ Error: Invalid amount "${raw}". Amount must be greater than 0.`);
        process.exit(1);
    }
    return parsed;
}
// Initialize MPesa instance
function getMpesaInstance() {
    const consumerKey = process.env.MPESA_CONSUMER_KEY;
    const consumerSecret = process.env.MPESA_CONSUMER_SECRET;
    const shortcode = process.env.MPESA_SHORTCODE;
    const passkey = process.env.MPESA_PASSKEY;
    // Validate required config
    if (!consumerKey || !consumerSecret || !shortcode || !passkey) {
        console.error('❌ Error: Missing required environment variables');
        console.error('Please set: MPESA_CONSUMER_KEY, MPESA_CONSUMER_SECRET, MPESA_SHORTCODE, MPESA_PASSKEY');
        console.error('You can create a .env file in your current directory');
        process.exit(1);
    }
    return new index_js_1.default({
        cKey: consumerKey,
        cSecret: consumerSecret,
        shortcode,
        passkey,
        env: (process.env.MPESA_ENVIRONMENT || 'sandbox'),
        initiatorName: process.env.MPESA_INITIATOR_NAME,
        securityCredential: process.env.MPESA_SECURITY_CREDENTIAL,
        callbackUrl: process.env.MPESA_CALLBACK_URL,
        resultUrl: process.env.MPESA_RESULT_URL,
        timeoutUrl: process.env.MPESA_TIMEOUT_URL,
    });
}
// STK Push Command
program
    .command('stk-push')
    .description('Initiate STK Push payment')
    .requiredOption('-p, --phone <number>', 'Phone number (254XXXXXXXXX)')
    .requiredOption('-a, --amount <number>', 'Amount to charge')
    .option('-r, --reference <text>', 'Account reference', 'CLI-Payment')
    .option('-d, --description <text>', 'Transaction description', 'Payment via CLI')
    .option('-c, --callback <url>', 'Callback URL')
    .action(async (options) => {
    try {
        const mpesa = getMpesaInstance();
        const amount = parsePositiveIntegerAmount(options.amount);
        console.log('🚀 Initiating STK Push...\n');
        const response = await mpesa.stkPush({
            amount,
            phone: options.phone,
            accountReference: options.reference,
            transactionDesc: options.description,
            callbackUrl: options.callback || process.env.MPESA_CALLBACK_URL,
        });
        console.log('✅ STK Push Initiated Successfully!\n');
        console.log('📋 Details:');
        console.log('  Checkout Request ID:', response.CheckoutRequestID);
        console.log('  Merchant Request ID:', response.MerchantRequestID);
        console.log('  Response Code:', response.ResponseCode);
        console.log('  Customer Message:', response.CustomerMessage);
        console.log('\n💡 Tip: Use "mpesa-cli stk-query" to check payment status');
    }
    catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        console.error('❌ Error:', message);
        process.exit(1);
    }
});
// STK Query Command
program
    .command('stk-query')
    .description('Query STK Push payment status')
    .requiredOption('-i, --id <checkoutRequestId>', 'Checkout Request ID')
    .action(async (options) => {
    try {
        const mpesa = getMpesaInstance();
        console.log('🔍 Querying STK Push status...\n');
        const response = await mpesa.stkQuery({
            checkoutRequestId: options.id,
        });
        console.log('📊 Payment Status:\n');
        console.log('  Result Code:', response.ResultCode);
        console.log('  Result Description:', response.ResultDesc);
        console.log('  Merchant Request ID:', response.MerchantRequestID);
        console.log('  Checkout Request ID:', response.CheckoutRequestID);
        if (response.ResultCode === '0') {
            console.log('\n✅ Payment was successful!');
        }
        else {
            console.log('\n❌ Payment failed or was cancelled');
        }
    }
    catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        console.error('❌ Error:', message);
        process.exit(1);
    }
});
// C2B Register URLs Command
program
    .command('c2b-register')
    .description('Register C2B validation and confirmation URLs')
    .option('-v, --validation <url>', 'Validation URL')
    .option('-c, --confirmation <url>', 'Confirmation URL')
    .option('-t, --response-type <type>', 'Response type (Completed/Cancelled)', 'Completed')
    .action(async (options) => {
    try {
        const mpesa = getMpesaInstance();
        console.log('📝 Registering C2B URLs...\n');
        const response = await mpesa.c2bRegister({
            validationUrl: options.validation || process.env.MPESA_VALIDATION_URL || '',
            confirmationUrl: options.confirmation || process.env.MPESA_CONFIRMATION_URL || '',
            responseType: options.responseType,
        });
        console.log('✅ URLs Registered Successfully!\n');
        console.log('📋 Response:');
        console.log('  Originator Conversation ID:', response.OriginatorCoversationID);
        console.log('  Response Code:', response.ResponseCode);
        console.log('  Response Description:', response.ResponseDescription);
    }
    catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        console.error('❌ Error:', message);
        process.exit(1);
    }
});
// B2C Payment Command
program
    .command('b2c')
    .description('Send B2C payment (Business to Customer)')
    .requiredOption('-p, --phone <number>', 'Phone number (254XXXXXXXXX)')
    .requiredOption('-a, --amount <number>', 'Amount to send')
    .option('-t, --type <commandId>', 'Command ID (BusinessPayment/SalaryPayment/PromotionPayment)', 'BusinessPayment')
    .option('-o, --occasion <text>', 'Occasion')
    .option('-r, --remarks <text>', 'Remarks', 'B2C Payment via CLI')
    .action(async (options) => {
    try {
        const mpesa = getMpesaInstance();
        const amount = parsePositiveIntegerAmount(options.amount);
        console.log('💸 Initiating B2C Payment...\n');
        const response = await mpesa.b2c({
            amount,
            phone: options.phone,
            commandId: options.type,
            occasion: options.occasion || 'Payment',
            remarks: options.remarks,
            resultUrl: process.env.MPESA_RESULT_URL,
            timeoutUrl: process.env.MPESA_TIMEOUT_URL,
        });
        console.log('✅ B2C Payment Initiated!\n');
        console.log('📋 Details:');
        console.log('  Conversation ID:', response.ConversationID);
        console.log('  Originator Conversation ID:', response.OriginatorConversationID);
        console.log('  Response Code:', response.ResponseCode);
        console.log('  Response Description:', response.ResponseDescription);
    }
    catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        console.error('❌ Error:', message);
        process.exit(1);
    }
});
// Token Command
program
    .command('token')
    .description('Generate OAuth access token')
    .action(async () => {
    try {
        const mpesa = getMpesaInstance();
        console.log('🔑 Generating access token...\n');
        const token = await mpesa.getAccessToken();
        const expiry = mpesa.getTokenExpiry();
        console.log('✅ Token Generated Successfully!\n');
        console.log('📋 Token Details:');
        console.log('  Token:', token.substring(0, 20) + '...');
        console.log('  Expires At:', expiry ? new Date(expiry).toLocaleString() : 'Unknown');
        console.log('\n💡 Token is cached and will be reused for subsequent requests');
    }
    catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        console.error('❌ Error:', message);
        process.exit(1);
    }
});
// Config Command
program
    .command('config')
    .description('Display current configuration')
    .action(() => {
    console.log('⚙️  Current Configuration:\n');
    console.log('  Environment:', process.env.MPESA_ENVIRONMENT || 'sandbox');
    console.log('  Consumer Key:', process.env.MPESA_CONSUMER_KEY ? '✓ Set' : '✗ Not set');
    console.log('  Consumer Secret:', process.env.MPESA_CONSUMER_SECRET ? '✓ Set' : '✗ Not set');
    console.log('  Shortcode:', process.env.MPESA_SHORTCODE || '✗ Not set');
    console.log('  Passkey:', process.env.MPESA_PASSKEY ? '✓ Set' : '✗ Not set');
    console.log('\n📝 Callback URLs:');
    console.log('  Callback URL:', process.env.MPESA_CALLBACK_URL || '✗ Not set');
    console.log('  Result URL:', process.env.MPESA_RESULT_URL || '✗ Not set');
    console.log('  Timeout URL:', process.env.MPESA_TIMEOUT_URL || '✗ Not set');
    console.log('  Validation URL:', process.env.MPESA_VALIDATION_URL || '✗ Not set');
    console.log('  Confirmation URL:', process.env.MPESA_CONFIRMATION_URL || '✗ Not set');
});
program.parse();
