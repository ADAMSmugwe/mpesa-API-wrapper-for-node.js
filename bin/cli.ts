#!/usr/bin/env node

import { Command } from 'commander';
import Mpesa from '../dist/index.js';
import * as dotenv from 'dotenv';
import { readFileSync } from 'fs';
import { resolve } from 'path';

type MpesaConstructor = typeof Mpesa;
type MpesaClient = InstanceType<MpesaConstructor>;
type Env = Record<string, string | undefined>;

export interface CliDependencies {
  /** Mpesa client constructor (injectable for tests). */
  MpesaClass?: MpesaConstructor;
  /** Environment variables source. Defaults to `process.env`. */
  env?: Env;
  /** stdout writer. Defaults to `console.log`. */
  log?: (...args: unknown[]) => void;
  /** stderr writer. Defaults to `console.error`. */
  error?: (...args: unknown[]) => void;
  /** Process exit. Defaults to `process.exit`. */
  exit?: (code: number) => never;
  /** CLI version string. Defaults to the package.json version. */
  version?: string;
}

const REQUIRED_ENV = [
  'MPESA_CONSUMER_KEY',
  'MPESA_CONSUMER_SECRET',
  'MPESA_SHORTCODE',
  'MPESA_PASSKEY',
] as const;

/**
 * Parses a CLI amount, accepting only positive whole numbers (Daraja rejects decimals).
 * @throws Error when the amount is not a positive integer.
 */
export function parsePositiveIntegerAmount(raw: string): number {
  const trimmed = String(raw ?? '').trim();
  if (!/^\d+$/.test(trimmed)) {
    throw new Error(`Invalid amount "${raw}". Amount must be a positive whole number.`);
  }
  const parsed = parseInt(trimmed, 10);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    throw new Error(`Invalid amount "${raw}". Amount must be greater than 0.`);
  }
  return parsed;
}

/**
 * Builds an Mpesa client from `MPESA_*` environment variables.
 * @throws Error listing the missing variables when required config is absent.
 */
export function createMpesaFromEnv(env: Env, MpesaClass: MpesaConstructor = Mpesa): MpesaClient {
  const missing = REQUIRED_ENV.filter((name) => !env[name]);
  if (missing.length > 0) {
    throw new Error(
      `Missing required environment variables: ${missing.join(', ')}. ` +
        'Set them in your shell or in a .env file in the current directory.',
    );
  }

  return new MpesaClass({
    consumerKey: env.MPESA_CONSUMER_KEY,
    consumerSecret: env.MPESA_CONSUMER_SECRET,
    shortcode: env.MPESA_SHORTCODE as string,
    passkey: env.MPESA_PASSKEY as string,
    environment: (env.MPESA_ENVIRONMENT || 'sandbox') as 'sandbox' | 'production',
    initiatorName: env.MPESA_INITIATOR_NAME,
    securityCredential: env.MPESA_SECURITY_CREDENTIAL,
    callbackUrl: env.MPESA_CALLBACK_URL,
    resultUrl: env.MPESA_RESULT_URL,
    timeoutUrl: env.MPESA_TIMEOUT_URL,
  });
}

function readPackageVersion(): string {
  try {
    return JSON.parse(readFileSync(resolve(__dirname, '../package.json'), 'utf-8')).version;
  } catch {
    return '0.0.0';
  }
}

/**
 * Creates the `mpesa-cli` commander program. All side effects are injectable for testing.
 */
export function createProgram(deps: CliDependencies = {}): Command {
  const MpesaClass = deps.MpesaClass ?? Mpesa;
  const env = deps.env ?? process.env;
  const log = deps.log ?? console.log;
  const error = deps.error ?? console.error;
  const exit = deps.exit ?? ((code: number) => process.exit(code));

  const fail = (err: unknown): never => {
    const message = err instanceof Error ? err.message : String(err);
    error('❌ Error:', message);
    return exit(1);
  };

  const program = new Command();

  program
    .name('mpesa-cli')
    .description(
      'daraja-ts CLI - Test and interact with Safaricom M-Pesa Daraja API from the command line',
    )
    .version(deps.version ?? readPackageVersion());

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
        const amount = parsePositiveIntegerAmount(options.amount);
        const mpesa = createMpesaFromEnv(env, MpesaClass);

        log('🚀 Initiating STK Push...\n');

        const response = await mpesa.stkPush({
          amount,
          phone: options.phone,
          accountReference: options.reference,
          transactionDesc: options.description,
          callbackUrl: options.callback || env.MPESA_CALLBACK_URL,
        });

        log('✅ STK Push Initiated Successfully!\n');
        log('📋 Details:');
        log('  Checkout Request ID:', response.CheckoutRequestID);
        log('  Merchant Request ID:', response.MerchantRequestID);
        log('  Response Code:', response.ResponseCode);
        log('  Customer Message:', response.CustomerMessage);
        log('\n💡 Tip: Use "mpesa-cli stk-query" to check payment status');
      } catch (err: unknown) {
        fail(err);
      }
    });

  // STK Query Command
  program
    .command('stk-query')
    .description('Query STK Push payment status')
    .requiredOption('-i, --id <checkoutRequestId>', 'Checkout Request ID')
    .action(async (options) => {
      try {
        const mpesa = createMpesaFromEnv(env, MpesaClass);

        log('🔍 Querying STK Push status...\n');

        const response = await mpesa.stkQuery({
          checkoutRequestId: options.id,
        });

        log('📊 Payment Status:\n');
        log('  Result Code:', response.ResultCode);
        log('  Result Description:', response.ResultDesc);
        log('  Merchant Request ID:', response.MerchantRequestID);
        log('  Checkout Request ID:', response.CheckoutRequestID);

        if (String(response.ResultCode) === '0') {
          log('\n✅ Payment was successful!');
        } else {
          log('\n❌ Payment failed or was cancelled');
        }
      } catch (err: unknown) {
        fail(err);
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
        const mpesa = createMpesaFromEnv(env, MpesaClass);

        log('📝 Registering C2B URLs...\n');

        const response = await mpesa.c2bRegister({
          validationUrl: options.validation || env.MPESA_VALIDATION_URL || '',
          confirmationUrl: options.confirmation || env.MPESA_CONFIRMATION_URL || '',
          responseType: options.responseType as 'Completed' | 'Cancelled',
        });

        log('✅ URLs Registered Successfully!\n');
        log('📋 Response:');
        log('  Originator Conversation ID:', response.OriginatorCoversationID);
        log('  Response Code:', response.ResponseCode);
        log('  Response Description:', response.ResponseDescription);
      } catch (err: unknown) {
        fail(err);
      }
    });

  // B2C Payment Command
  program
    .command('b2c')
    .description('Send B2C payment (Business to Customer)')
    .requiredOption('-p, --phone <number>', 'Phone number (254XXXXXXXXX)')
    .requiredOption('-a, --amount <number>', 'Amount to send')
    .option(
      '-t, --type <commandId>',
      'Command ID (BusinessPayment/SalaryPayment/PromotionPayment)',
      'BusinessPayment',
    )
    .option('-o, --occasion <text>', 'Occasion')
    .option('-r, --remarks <text>', 'Remarks', 'B2C Payment via CLI')
    .action(async (options) => {
      try {
        const amount = parsePositiveIntegerAmount(options.amount);
        const mpesa = createMpesaFromEnv(env, MpesaClass);

        log('💸 Initiating B2C Payment...\n');

        const response = await mpesa.b2c({
          amount,
          phone: options.phone,
          commandId: options.type as 'BusinessPayment' | 'SalaryPayment' | 'PromotionPayment',
          occasion: options.occasion || 'Payment',
          remarks: options.remarks,
          resultUrl: env.MPESA_RESULT_URL,
          timeoutUrl: env.MPESA_TIMEOUT_URL,
        });

        log('✅ B2C Payment Initiated!\n');
        log('📋 Details:');
        log('  Conversation ID:', response.ConversationID);
        log('  Originator Conversation ID:', response.OriginatorConversationID);
        log('  Response Code:', response.ResponseCode);
        log('  Response Description:', response.ResponseDescription);
      } catch (err: unknown) {
        fail(err);
      }
    });

  // Token Command
  program
    .command('token')
    .description('Generate OAuth access token')
    .action(async () => {
      try {
        const mpesa = createMpesaFromEnv(env, MpesaClass);

        log('🔑 Generating access token...\n');

        const token = await mpesa.getAccessToken();
        const expiry = mpesa.getTokenExpiry();

        log('✅ Token Generated Successfully!\n');
        log('📋 Token Details:');
        log('  Token:', token.substring(0, 20) + '...');
        log('  Expires At:', expiry ? new Date(expiry).toLocaleString() : 'Unknown');
        log('\n💡 Token is cached and will be reused for subsequent requests');
      } catch (err: unknown) {
        fail(err);
      }
    });

  // Config Command
  program
    .command('config')
    .description('Display current configuration (secrets are never printed)')
    .action(() => {
      log('⚙️  Current Configuration:\n');
      log('  Environment:', env.MPESA_ENVIRONMENT || 'sandbox');
      log('  Consumer Key:', env.MPESA_CONSUMER_KEY ? '✓ Set' : '✗ Not set');
      log('  Consumer Secret:', env.MPESA_CONSUMER_SECRET ? '✓ Set' : '✗ Not set');
      log('  Shortcode:', env.MPESA_SHORTCODE || '✗ Not set');
      log('  Passkey:', env.MPESA_PASSKEY ? '✓ Set' : '✗ Not set');
      log('\n📝 Callback URLs:');
      log('  Callback URL:', env.MPESA_CALLBACK_URL || '✗ Not set');
      log('  Result URL:', env.MPESA_RESULT_URL || '✗ Not set');
      log('  Timeout URL:', env.MPESA_TIMEOUT_URL || '✗ Not set');
      log('  Validation URL:', env.MPESA_VALIDATION_URL || '✗ Not set');
      log('  Confirmation URL:', env.MPESA_CONFIRMATION_URL || '✗ Not set');
    });

  // Account Balance Command
  program
    .command('balance')
    .description('Query M-Pesa organization account balance')
    .option('-s, --shortcode <shortcode>', 'PartyA shortcode (defaults to MPESA_SHORTCODE)')
    .option('-i, --identifier-type <type>', 'Identifier type (1, 2, or 4)', '4')
    .option('-r, --remarks <text>', 'Remarks', 'Account Balance Query via CLI')
    .action(async (options) => {
      try {
        const mpesa = createMpesaFromEnv(env, MpesaClass);

        log('💰 Querying Account Balance...\n');

        const response = await mpesa.accountBalance({
          partyA: options.shortcode,
          identifierType: options.identifierType as '1' | '2' | '4',
          remarks: options.remarks,
          resultUrl: env.MPESA_RESULT_URL,
          timeoutUrl: env.MPESA_TIMEOUT_URL,
        });

        log('✅ Account Balance Query Initiated!\n');
        log('📋 Details:');
        log('  Conversation ID:', response.ConversationID);
        log('  Originator Conversation ID:', response.OriginatorConversationID);
        log('  Response Code:', response.ResponseCode);
        log('  Response Description:', response.ResponseDescription);
      } catch (err: unknown) {
        fail(err);
      }
    });

  // Transaction Reversal Command
  program
    .command('reverse')
    .description('Reverse an M-Pesa transaction')
    .requiredOption('-t, --transaction <id>', 'M-Pesa Transaction ID')
    .requiredOption('-a, --amount <number>', 'Transaction amount to reverse')
    .option('-p, --receiver <party>', 'Receiver party (defaults to MPESA_SHORTCODE)')
    .option('-r, --remarks <text>', 'Remarks', 'Transaction Reversal via CLI')
    .option('-o, --occasion <text>', 'Occasion', 'Reversal')
    .action(async (options) => {
      try {
        const amount = parsePositiveIntegerAmount(options.amount);
        const mpesa = createMpesaFromEnv(env, MpesaClass);

        log('↩️  Initiating Transaction Reversal...\n');

        const response = await mpesa.reverseTransaction({
          transactionId: options.transaction,
          amount,
          receiverParty: options.receiver,
          remarks: options.remarks,
          occasion: options.occasion,
          resultUrl: env.MPESA_RESULT_URL,
          timeoutUrl: env.MPESA_TIMEOUT_URL,
        });

        log('✅ Reversal Initiated!\n');
        log('📋 Details:');
        log('  Conversation ID:', response.ConversationID);
        log('  Originator Conversation ID:', response.OriginatorConversationID);
        log('  Response Code:', response.ResponseCode);
        log('  Response Description:', response.ResponseDescription);
      } catch (err: unknown) {
        fail(err);
      }
    });

  // B2B Payment Command
  program
    .command('b2b')
    .description('Send B2B payment (Business to Business)')
    .requiredOption('-b, --party-b <shortcode>', 'Receiving business shortcode')
    .requiredOption('-a, --amount <number>', 'Amount to send')
    .option(
      '-t, --type <commandId>',
      'Command ID (BusinessPayBill/BusinessBuyGoods/DisburseFundsToBusiness/BusinessToBusinessTransfer/MerchantToMerchantTransfer)',
      'BusinessPayBill',
    )
    .option('-f, --reference <text>', 'Account reference')
    .option('-r, --remarks <text>', 'Remarks', 'B2B Payment via CLI')
    .action(async (options) => {
      try {
        const amount = parsePositiveIntegerAmount(options.amount);
        const mpesa = createMpesaFromEnv(env, MpesaClass);

        log('🏢 Initiating B2B Payment...\n');

        const response = await mpesa.b2b({
          amount,
          partyB: options.partyB,
          commandId: options.type as
            | 'BusinessPayBill'
            | 'BusinessBuyGoods'
            | 'DisburseFundsToBusiness'
            | 'BusinessToBusinessTransfer'
            | 'MerchantToMerchantTransfer',
          accountReference: options.reference,
          remarks: options.remarks,
          resultUrl: env.MPESA_RESULT_URL,
          timeoutUrl: env.MPESA_TIMEOUT_URL,
        });

        log('✅ B2B Payment Initiated!\n');
        log('📋 Details:');
        log('  Conversation ID:', response.ConversationID);
        log('  Originator Conversation ID:', response.OriginatorConversationID);
        log('  Response Code:', response.ResponseCode);
        log('  Response Description:', response.ResponseDescription);
      } catch (err: unknown) {
        fail(err);
      }
    });

  // Dynamic QR Command
  program
    .command('qr')
    .description('Generate a Dynamic M-Pesa QR code')
    .requiredOption('-m, --merchant <name>', 'Merchant name')
    .requiredOption('-r, --ref <text>', 'Transaction reference number')
    .requiredOption('-a, --amount <number>', 'Amount')
    .option('-t, --trx-code <code>', 'Transaction code (BG/WA/PB/SM/SB)', 'PB')
    .option('-c, --cpi <identifier>', 'Credit Party Identifier (defaults to MPESA_SHORTCODE)')
    .option('-s, --size <pixels>', 'QR image size in pixels', '300')
    .action(async (options) => {
      try {
        const amount = parsePositiveIntegerAmount(options.amount);
        const mpesa = createMpesaFromEnv(env, MpesaClass);

        log('📱 Generating Dynamic QR Code...\n');

        const response = await mpesa.generateQr({
          merchantName: options.merchant,
          refNo: options.ref,
          amount,
          trxCode: options.trxCode as 'BG' | 'WA' | 'PB' | 'SM' | 'SB',
          cpi: options.cpi,
          size: options.size,
        });

        log('✅ Dynamic QR Generated!\n');
        log('📋 Details:');
        log('  Request ID:', response.RequestID);
        log('  Response Code:', response.ResponseCode);
        log('  Response Description:', response.ResponseDescription);
        log('  QR Code (Base64 length):', response.QRCode ? response.QRCode.length : 0);
      } catch (err: unknown) {
        fail(err);
      }
    });

  return program;
}

if (require.main === module) {
  dotenv.config();
  createProgram()
    .parseAsync(process.argv)
    .catch((err: unknown) => {
      console.error('❌ Error:', err instanceof Error ? err.message : String(err));
      process.exit(1);
    });
}
