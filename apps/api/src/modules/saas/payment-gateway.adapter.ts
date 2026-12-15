import { ERROR_CODES } from "@bolxolve/contracts";
import { ApiHttpError } from "../../middleware/error-handler.js";

export interface PaymentInitiationRequest {
  organizationId: string;
  organizationBillingPeriodId: string;
  paymentReference: string;
  amountMinor: number;
  currencyCode: string;
  customerEmail?: string | null;
  customerName?: string | null;
}

export interface PaymentInitiationResult {
  providerCode: string;
  providerReference: string;
  checkoutUrl: string | null;
  requiresManualConfirmation: boolean;
  instructions: string;
  metadata?: Record<string, unknown>;
}

export interface VerifiedWebhookEventPayload {
  providerEventId: string;
  eventType: string;
  paymentReference: string;
  providerTransactionId: string;
  outcome: "SUCCEEDED" | "FAILED";
  failureReason?: string;
  payloadHash: string;
  rawPayload: Record<string, unknown>;
}

export interface BillingPaymentProviderAdapter {
  readonly providerCode: string;
  readonly displayName: string;
  readonly onlineCheckoutSupported: boolean;
  initiatePayment(req: PaymentInitiationRequest): Promise<PaymentInitiationResult>;
  verifyWebhookAndParse(
    headers: Record<string, string | string[] | undefined>,
    rawBody: unknown,
  ): Promise<VerifiedWebhookEventPayload>;
}

const manualTransferAdapter: BillingPaymentProviderAdapter = {
  providerCode: "MANUAL_BANK_TRANSFER",
  displayName: "Manual / Bank Transfer Verification",
  onlineCheckoutSupported: false,
  async initiatePayment(req) {
    return {
      providerCode: "MANUAL_BANK_TRANSFER",
      providerReference: req.paymentReference,
      checkoutUrl: null,
      requiresManualConfirmation: true,
      instructions:
        "No online payment gateway is selected yet. Transfer against reference " +
        `${req.paymentReference} and await authorized Platform Admin verification.`,
      metadata: {
        mode: "MANUAL_VERIFICATION",
        onlineGatewaySelected: false,
      },
    };
  },
  async verifyWebhookAndParse() {
    throw new ApiHttpError(
      501,
      ERROR_CODES.CONSTRAINT_VIOLATION,
      "Manual verification adapter does not accept automated provider webhooks",
    );
  },
};

const unselectedGatewayAdapter: BillingPaymentProviderAdapter = {
  providerCode: "UNSELECTED",
  displayName: "Online Gateway Pending Selection",
  onlineCheckoutSupported: false,
  async initiatePayment() {
    throw new ApiHttpError(
      501,
      ERROR_CODES.CONSTRAINT_VIOLATION,
      "Online payment gateway has not been selected yet. Use MANUAL_BANK_TRANSFER or register a payment provider adapter.",
    );
  },
  async verifyWebhookAndParse() {
    throw new ApiHttpError(
      501,
      ERROR_CODES.CONSTRAINT_VIOLATION,
      "No online payment gateway is configured for webhooks yet",
    );
  },
};

const adapterRegistry = new Map<string, BillingPaymentProviderAdapter>([
  [manualTransferAdapter.providerCode, manualTransferAdapter],
  [unselectedGatewayAdapter.providerCode, unselectedGatewayAdapter],
]);

export function registerPaymentProviderAdapter(adapter: BillingPaymentProviderAdapter): void {
  adapterRegistry.set(adapter.providerCode.toUpperCase(), adapter);
}

export function unregisterPaymentProviderAdapter(providerCode: string): void {
  adapterRegistry.delete(providerCode.toUpperCase());
}

export function getPaymentProviderAdapter(providerCode: string): BillingPaymentProviderAdapter {
  const normalized = providerCode.trim().toUpperCase();
  const adapter = adapterRegistry.get(normalized);
  if (!adapter) {
    throw new ApiHttpError(
      400,
      ERROR_CODES.VALIDATION_ERROR,
      `Payment provider adapter "${providerCode}" is not configured`,
    );
  }
  return adapter;
}

export function listPaymentProviderAdapters() {
  return [...adapterRegistry.values()].map((adapter) => ({
    providerCode: adapter.providerCode,
    displayName: adapter.displayName,
    onlineCheckoutSupported: adapter.onlineCheckoutSupported,
  }));
}
