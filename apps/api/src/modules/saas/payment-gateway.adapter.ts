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

const simulatedCheckoutAdapter: BillingPaymentProviderAdapter = {
  providerCode: "SIMULATED_CHECKOUT",
  displayName: "Simulated Online Checkout (Test Card / Paystack)",
  onlineCheckoutSupported: true,
  async initiatePayment(req) {
    return {
      providerCode: "SIMULATED_CHECKOUT",
      providerReference: req.paymentReference,
      checkoutUrl: `#simulated-checkout:${req.paymentReference}`,
      requiresManualConfirmation: false,
      instructions:
        `Simulated online checkout ready for reference ${req.paymentReference}. Complete simulation in checkout modal to test instant settlement.`,
      metadata: {
        mode: "SIMULATED_ONLINE_GATEWAY",
        onlineGatewaySelected: true,
      },
    };
  },
  async verifyWebhookAndParse(_headers, rawBody) {
    if (!isSimulatedCheckoutEnabled()) {
      throw new ApiHttpError(
        403,
        ERROR_CODES.FORBIDDEN,
        "Simulated checkout webhook is disabled in production",
      );
    }
    const body = (rawBody && typeof rawBody === "object" ? rawBody : {}) as Record<
      string,
      unknown
    >;
    const providerEventId =
      typeof body.eventId === "string" && body.eventId.trim()
        ? body.eventId.trim()
        : `sim-evt-${Date.now()}`;
    const paymentReference =
      typeof body.paymentReference === "string" ? body.paymentReference.trim() : "";
    if (!paymentReference) {
      throw new ApiHttpError(
        400,
        ERROR_CODES.VALIDATION_ERROR,
        "Simulated webhook payload requires paymentReference",
      );
    }
    const outcome = body.outcome === "FAILED" ? "FAILED" : "SUCCEEDED";
    return {
      providerEventId,
      eventType: outcome === "SUCCEEDED" ? "charge.success" : "charge.failed",
      paymentReference,
      providerTransactionId:
        typeof body.txnId === "string" && body.txnId.trim()
          ? body.txnId.trim()
          : `SIM-TXN-${Date.now()}`,
      outcome,
      failureReason:
        typeof body.failureReason === "string" ? body.failureReason.trim() : undefined,
      payloadHash: `sim-${providerEventId}-${paymentReference}-${outcome}`,
      rawPayload: body,
    };
  },
};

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
  [simulatedCheckoutAdapter.providerCode, simulatedCheckoutAdapter],
  [manualTransferAdapter.providerCode, manualTransferAdapter],
  [unselectedGatewayAdapter.providerCode, unselectedGatewayAdapter],
]);

export function registerPaymentProviderAdapter(adapter: BillingPaymentProviderAdapter): void {
  adapterRegistry.set(adapter.providerCode.toUpperCase(), adapter);
}

export function unregisterPaymentProviderAdapter(providerCode: string): void {
  adapterRegistry.delete(providerCode.toUpperCase());
}

export function isSimulatedCheckoutEnabled(): boolean {
  return process.env.NODE_ENV !== "production" || process.env.ALLOW_SIMULATED_BILLING === "true";
}

export function getPaymentProviderAdapter(providerCode: string): BillingPaymentProviderAdapter {
  const normalized = providerCode.trim().toUpperCase();
  if (normalized === "SIMULATED_CHECKOUT" && !isSimulatedCheckoutEnabled()) {
    throw new ApiHttpError(
      403,
      ERROR_CODES.FORBIDDEN,
      "Simulated checkout gateway is disabled in production. Use MANUAL_BANK_TRANSFER or a signed live payment provider.",
    );
  }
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
  const simEnabled = isSimulatedCheckoutEnabled();
  return [...adapterRegistry.values()]
    .filter((adapter) => simEnabled || adapter.providerCode !== "SIMULATED_CHECKOUT")
    .map((adapter) => ({
      providerCode: adapter.providerCode,
      displayName: adapter.displayName,
      onlineCheckoutSupported: adapter.onlineCheckoutSupported,
    }));
}
