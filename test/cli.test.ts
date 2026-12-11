/**
 * Tests for mpesa-cli
 */

jest.mock(
  '../dist/index.js',
  () => ({
    __esModule: true,
    default: jest.fn(),
  }),
  { virtual: true },
);

import {
  parsePositiveIntegerAmount,
  createMpesaFromEnv,
  createProgram,
  CliDependencies,
} from '../bin/cli';

describe('mpesa-cli', () => {
  describe('parsePositiveIntegerAmount', () => {
    it('should parse valid positive integer strings', () => {
      expect(parsePositiveIntegerAmount('100')).toBe(100);
      expect(parsePositiveIntegerAmount(' 42 ')).toBe(42);
    });

    it('should throw for 0, negative, decimal, or non-numeric inputs', () => {
      expect(() => parsePositiveIntegerAmount('0')).toThrow();
      expect(() => parsePositiveIntegerAmount('-10')).toThrow();
      expect(() => parsePositiveIntegerAmount('10.5')).toThrow();
      expect(() => parsePositiveIntegerAmount('abc')).toThrow();
      expect(() => parsePositiveIntegerAmount('')).toThrow();
    });
  });

  describe('createMpesaFromEnv', () => {
    const validEnv = {
      MPESA_CONSUMER_KEY: 'ck',
      MPESA_CONSUMER_SECRET: 'cs',
      MPESA_SHORTCODE: '174379',
      MPESA_PASSKEY: 'pk',
      MPESA_ENVIRONMENT: 'production',
      MPESA_INITIATOR_NAME: 'init',
      MPESA_SECURITY_CREDENTIAL: 'sec',
      MPESA_CALLBACK_URL: 'https://example.com/cb',
      MPESA_RESULT_URL: 'https://example.com/res',
      MPESA_TIMEOUT_URL: 'https://example.com/to',
    };

    it('should throw listing missing required variables', () => {
      expect(() => createMpesaFromEnv({})).toThrow(
        /MPESA_CONSUMER_KEY, MPESA_CONSUMER_SECRET, MPESA_SHORTCODE, MPESA_PASSKEY/,
      );
    });

    it('should instantiate MpesaClass with canonical config and optional URLs/credentials', () => {
      const MockMpesa = jest.fn();
      createMpesaFromEnv(validEnv, MockMpesa as unknown as CliDependencies['MpesaClass']);

      expect(MockMpesa).toHaveBeenCalledWith({
        consumerKey: 'ck',
        consumerSecret: 'cs',
        shortcode: '174379',
        passkey: 'pk',
        environment: 'production',
        initiatorName: 'init',
        securityCredential: 'sec',
        callbackUrl: 'https://example.com/cb',
        resultUrl: 'https://example.com/res',
        timeoutUrl: 'https://example.com/to',
      });
    });
  });

  describe('CLI commands', () => {
    function buildTestProgram(overrides: Partial<CliDependencies> = {}) {
      const mockClient = {
        stkPush: jest.fn().mockResolvedValue({
          CheckoutRequestID: 'cr_1',
          MerchantRequestID: 'mr_1',
          ResponseCode: '0',
          CustomerMessage: 'Success',
        }),
        stkQuery: jest.fn().mockResolvedValue({
          ResultCode: '0',
          ResultDesc: 'Success',
          MerchantRequestID: 'mr_1',
          CheckoutRequestID: 'cr_1',
        }),
        c2bRegister: jest.fn().mockResolvedValue({
          OriginatorCoversationID: 'orig_1',
          ResponseCode: '0',
          ResponseDescription: 'Success',
        }),
        b2c: jest.fn().mockResolvedValue({
          ConversationID: 'conv_1',
          OriginatorConversationID: 'orig_b2c',
          ResponseCode: '0',
          ResponseDescription: 'Success',
        }),
        accountBalance: jest.fn().mockResolvedValue({
          ConversationID: 'conv_bal',
          OriginatorConversationID: 'orig_bal',
          ResponseCode: '0',
          ResponseDescription: 'Success',
        }),
        reverseTransaction: jest.fn().mockResolvedValue({
          ConversationID: 'conv_rev',
          OriginatorConversationID: 'orig_rev',
          ResponseCode: '0',
          ResponseDescription: 'Success',
        }),
        b2b: jest.fn().mockResolvedValue({
          ConversationID: 'conv_b2b',
          OriginatorConversationID: 'orig_b2b',
          ResponseCode: '0',
          ResponseDescription: 'Success',
        }),
        generateQr: jest.fn().mockResolvedValue({
          RequestID: 'qr_1',
          ResponseCode: '00',
          ResponseDescription: 'Success',
          QRCode: 'abc123',
        }),
        getAccessToken: jest.fn().mockResolvedValue('tok_1234567890123456789012345'),
        getTokenExpiry: jest.fn().mockReturnValue(Date.now() + 3600000),
      };

      const MockMpesa = jest.fn().mockImplementation(() => mockClient);
      const log = jest.fn();
      const error = jest.fn();
      const exit = jest.fn(((code: number) => {
        throw new Error(`EXIT:${code}`);
      }) as (code: number) => never);

      const env = {
        MPESA_CONSUMER_KEY: 'ck',
        MPESA_CONSUMER_SECRET: 'cs',
        MPESA_SHORTCODE: '174379',
        MPESA_PASSKEY: 'pk',
        MPESA_ENVIRONMENT: 'sandbox',
        MPESA_CALLBACK_URL: 'https://example.com/cb',
        MPESA_RESULT_URL: 'https://example.com/res',
        MPESA_TIMEOUT_URL: 'https://example.com/to',
        MPESA_VALIDATION_URL: 'https://example.com/val',
        MPESA_CONFIRMATION_URL: 'https://example.com/conf',
      };

      const program = createProgram({
        MpesaClass: MockMpesa as unknown as CliDependencies['MpesaClass'],
        env,
        log,
        error,
        exit,
        version: '2.0.1',
        ...overrides,
      });

      return { program, mockClient, log, error, exit };
    }

    it('should run stk-push command', async () => {
      const { program, mockClient } = buildTestProgram();
      await program.parseAsync([
        'node',
        'mpesa-cli',
        'stk-push',
        '-p',
        '254712345678',
        '-a',
        '150',
        '-r',
        'INV-1',
      ]);

      expect(mockClient.stkPush).toHaveBeenCalledWith({
        amount: 150,
        phone: '254712345678',
        accountReference: 'INV-1',
        transactionDesc: 'Payment via CLI',
        callbackUrl: 'https://example.com/cb',
      });
    });

    it('should run stk-query command for both 0 and non-0 result codes', async () => {
      const { program, mockClient, log } = buildTestProgram();
      await program.parseAsync(['node', 'mpesa-cli', 'stk-query', '-i', 'cr_1']);
      expect(mockClient.stkQuery).toHaveBeenCalledWith({ checkoutRequestId: 'cr_1' });
      expect(log).toHaveBeenCalledWith('\n✅ Payment was successful!');

      mockClient.stkQuery.mockResolvedValueOnce({
        ResultCode: '1032',
        ResultDesc: 'Cancelled',
        MerchantRequestID: 'mr_2',
        CheckoutRequestID: 'cr_2',
      });
      await program.parseAsync(['node', 'mpesa-cli', 'stk-query', '-i', 'cr_2']);
      expect(log).toHaveBeenCalledWith('\n❌ Payment failed or was cancelled');
    });

    it('should run c2b-register, b2c, token, and config commands', async () => {
      const { program, mockClient, log } = buildTestProgram();

      await program.parseAsync(['node', 'mpesa-cli', 'c2b-register']);
      expect(mockClient.c2bRegister).toHaveBeenCalledWith({
        validationUrl: 'https://example.com/val',
        confirmationUrl: 'https://example.com/conf',
        responseType: 'Completed',
      });

      await program.parseAsync([
        'node',
        'mpesa-cli',
        'b2c',
        '-p',
        '254712345678',
        '-a',
        '500',
        '-t',
        'SalaryPayment',
      ]);
      expect(mockClient.b2c).toHaveBeenCalledWith({
        amount: 500,
        phone: '254712345678',
        commandId: 'SalaryPayment',
        occasion: 'Payment',
        remarks: 'B2C Payment via CLI',
        resultUrl: 'https://example.com/res',
        timeoutUrl: 'https://example.com/to',
      });

      await program.parseAsync(['node', 'mpesa-cli', 'token']);
      expect(mockClient.getAccessToken).toHaveBeenCalledTimes(1);

      await program.parseAsync(['node', 'mpesa-cli', 'config']);
      expect(log).toHaveBeenCalledWith('  Shortcode:', '174379');
    });

    it('should run balance, reverse, b2b, and qr commands', async () => {
      const { program, mockClient } = buildTestProgram();

      await program.parseAsync(['node', 'mpesa-cli', 'balance']);
      expect(mockClient.accountBalance).toHaveBeenCalledWith({
        partyA: undefined,
        identifierType: '4',
        remarks: 'Account Balance Query via CLI',
        resultUrl: 'https://example.com/res',
        timeoutUrl: 'https://example.com/to',
      });

      await program.parseAsync(['node', 'mpesa-cli', 'reverse', '-t', 'OEI2AK4Q16', '-a', '250']);
      expect(mockClient.reverseTransaction).toHaveBeenCalledWith({
        transactionId: 'OEI2AK4Q16',
        amount: 250,
        receiverParty: undefined,
        remarks: 'Transaction Reversal via CLI',
        occasion: 'Reversal',
        resultUrl: 'https://example.com/res',
        timeoutUrl: 'https://example.com/to',
      });

      await program.parseAsync([
        'node',
        'mpesa-cli',
        'b2b',
        '-b',
        '600111',
        '-a',
        '1500',
        '-f',
        'INV-B2B',
      ]);
      expect(mockClient.b2b).toHaveBeenCalledWith({
        amount: 1500,
        partyB: '600111',
        commandId: 'BusinessPayBill',
        accountReference: 'INV-B2B',
        remarks: 'B2B Payment via CLI',
        resultUrl: 'https://example.com/res',
        timeoutUrl: 'https://example.com/to',
      });

      await program.parseAsync([
        'node',
        'mpesa-cli',
        'qr',
        '-m',
        'Acme',
        '-r',
        'QR-1',
        '-a',
        '100',
        '-t',
        'PB',
      ]);
      expect(mockClient.generateQr).toHaveBeenCalledWith({
        merchantName: 'Acme',
        refNo: 'QR-1',
        amount: 100,
        trxCode: 'PB',
        cpi: undefined,
        size: '300',
      });
    });

    it('should report error and exit(1) on invalid amount or missing credentials', async () => {
      const { program, error, exit } = buildTestProgram();
      await expect(
        program.parseAsync(['node', 'mpesa-cli', 'stk-push', '-p', '254712345678', '-a', '0']),
      ).rejects.toThrow('EXIT:1');
      expect(error).toHaveBeenCalledWith('❌ Error:', expect.stringMatching(/greater than 0/));
      expect(exit).toHaveBeenCalledWith(1);

      const missingEnv = buildTestProgram({ env: {} });
      await expect(missingEnv.program.parseAsync(['node', 'mpesa-cli', 'token'])).rejects.toThrow(
        'EXIT:1',
      );
      expect(missingEnv.error).toHaveBeenCalledWith(
        '❌ Error:',
        expect.stringMatching(/Missing required environment variables/),
      );
    });
  });
});
