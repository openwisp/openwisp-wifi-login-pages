import axios from "axios";
import {
  getGateways,
  getPaymentRoute,
  getPaymentLoginUrl,
  requiresInternet,
  clearPaymentReturnContext,
  readPaymentReturnContext,
  restorePaymentReturnContext,
  selectGateway,
  storePaymentReturnContext,
  takePaymentReturnContext,
  usesPaymentIframe,
} from "./payment";
import {sessionStorage} from "./storage";

jest.mock("axios");

describe("payment utilities", () => {
  afterEach(() => {
    sessionStorage.clear();
    jest.resetAllMocks();
  });

  it("fetches gateway metadata", async () => {
    const data = {payment_id: "payment-id", gateways: []};
    axios.mockResolvedValueOnce({data});
    await expect(
      getGateways("default", "payment-id", "token", "en"),
    ).resolves.toEqual(data);
    expect(axios).toHaveBeenCalledWith({
      method: "get",
      headers: {
        "content-type": "application/json",
        "accept-language": "en,en-US,en",
        Authorization: "Bearer token",
      },
      url: "/api/v1/default/payment/payment-id/gateway",
    });
  });

  it("selects a gateway", async () => {
    const data = {payment_gateway: "dummy"};
    axios.mockResolvedValueOnce({data});
    await expect(
      selectGateway("default", "payment-id", "dummy", "token", "en"),
    ).resolves.toEqual(data);
    expect(axios).toHaveBeenCalledWith({
      method: "patch",
      headers: {
        "content-type": "application/json",
        "accept-language": "en,en-US,en",
        Authorization: "Bearer token",
      },
      url: "/api/v1/default/payment/payment-id/gateway",
      data: {gateway: "dummy"},
    });
  });

  it("requires internet when the selected gateway requires it", () => {
    expect(requiresInternet({payment_requires_internet: true}, {})).toBe(true);
  });

  it("does not require internet when the selected gateway is offline", () => {
    expect(requiresInternet({payment_requires_internet: false}, {})).toBe(
      false,
    );
  });

  it("returns null when no gateway is selected", () => {
    expect(requiresInternet({payment_requires_internet: null}, {})).toBe(null);
  });

  it("uses the organization setting for a legacy payment", () => {
    expect(requiresInternet({}, {payment_requires_internet: true})).toBe(true);
  });

  it("uses the selected gateway iframe policy over the organization setting", () => {
    expect(
      usesPaymentIframe({payment_iframe: true}, {payment_iframe: false}),
    ).toBe(true);
    expect(
      usesPaymentIframe({payment_iframe: false}, {payment_iframe: true}),
    ).toBe(false);
  });

  it("uses the organization iframe policy for a legacy payment", () => {
    expect(usesPaymentIframe({}, {payment_iframe: true})).toBe(true);
    expect(usesPaymentIframe({}, {payment_iframe: false})).toBe(false);
  });

  it("keeps an unselected payment iframe policy as null", () => {
    expect(usesPaymentIframe({payment_iframe: null}, {})).toBe(null);
  });

  it("restores an external payment return context once", () => {
    const userData = {
      in_upgrade: true,
      payment_requires_internet: false,
    };
    storePaymentReturnContext(userData, {});
    expect(takePaymentReturnContext()).toEqual({
      inUpgrade: true,
      paymentRequiresInternet: false,
    });
    expect(takePaymentReturnContext()).toBe(null);
  });

  it("clears a pending payment return context", () => {
    storePaymentReturnContext(
      {in_upgrade: true, payment_requires_internet: false},
      {},
    );
    clearPaymentReturnContext();
    expect(takePaymentReturnContext()).toBe(null);
  });

  it("rejects malformed payment return contexts", () => {
    sessionStorage.setItem("ow_payment_return_context", "not json");
    expect(takePaymentReturnContext()).toBe(null);
  });

  it("does not store a context before gateway selection", () => {
    storePaymentReturnContext(
      {
        payment_requires_internet: null,
      },
      {},
    );
    expect(takePaymentReturnContext()).toBe(null);
  });

  it("routes an unselected gateway-aware payment to the gateway page", () => {
    const userData = {
      payment_id: "payment-id",
      payment_requires_internet: null,
      payment_iframe: null,
    };
    expect(
      getPaymentRoute("default", userData, {payment_requires_internet: true}),
    ).toBe("/default/payment/gateway");
  });

  it("routes an internet-requiring gateway-aware payment to the draft page", () => {
    const userData = {
      payment_id: "payment-id",
      payment_requires_internet: true,
    };
    expect(
      getPaymentRoute("default", userData, {payment_requires_internet: false}),
    ).toBe("/default/payment/draft");
  });

  it("routes an offline gateway-aware payment to the process page", () => {
    const userData = {
      payment_id: "payment-id",
      payment_requires_internet: false,
    };
    expect(
      getPaymentRoute("default", userData, {payment_requires_internet: true}),
    ).toBe("/default/payment/process");
  });

  it("routes a legacy internet-requiring payment to the draft page", () => {
    const userData = {payment_url: "https://payments.example/pay"};
    expect(
      getPaymentRoute("default", userData, {payment_requires_internet: true}),
    ).toBe("/default/payment/draft");
  });

  it("routes a legacy offline payment to the process page", () => {
    const userData = {payment_url: "https://payments.example/pay"};
    expect(
      getPaymentRoute("default", userData, {payment_requires_internet: false}),
    ).toBe("/default/payment/process");
  });

  it("routes to the status page when there is no pending payment", () => {
    expect(
      getPaymentRoute("default", {}, {payment_requires_internet: true}),
    ).toBe("/default/status");
  });

  it("does not route a blocked payment to its cached URL", () => {
    expect(
      getPaymentRoute(
        "default",
        {payment_url: "https://payments.example/pay", payment_blocked: true},
        {},
      ),
    ).toBe("/default/status");
  });

  it("does not route an exhausted payment to its cached URL", () => {
    expect(
      getPaymentRoute(
        "default",
        {
          payment_url: "https://payments.example/pay",
          remaining_payment_attempts: 0,
        },
        {},
      ),
    ).toBe("/default/status");
  });

  it("stores the original purchase identity for a gateway return", () => {
    storePaymentReturnContext(
      {
        username: "customer",
        order_id: "order-1",
        payment_id: "payment-1",
        in_upgrade: true,
        payment_requires_internet: true,
      },
      {},
      "default",
    );
    expect(takePaymentReturnContext("default")).toEqual({
      username: "customer",
      orgSlug: "default",
      orderId: "order-1",
      paymentId: "payment-1",
      inUpgrade: true,
      paymentRequiresInternet: true,
    });
  });

  it("stores the payment identity when an older server omits the order ID", () => {
    storePaymentReturnContext(
      {
        username: "customer",
        payment_id: "payment-1",
        payment_requires_internet: false,
      },
      {},
      "default",
    );
    expect(takePaymentReturnContext("default")).toEqual(
      expect.objectContaining({
        username: "customer",
        orgSlug: "default",
        paymentId: "payment-1",
      }),
    );
  });

  it("keeps payment return contexts isolated by organization", () => {
    storePaymentReturnContext(
      {
        username: "customer",
        payment_id: "payment-1",
        payment_requires_internet: false,
      },
      {},
      "org-one",
    );
    storePaymentReturnContext(
      {
        username: "customer",
        payment_id: "payment-2",
        payment_requires_internet: true,
      },
      {},
      "org-two",
    );

    expect(readPaymentReturnContext("org-one").paymentId).toBe("payment-1");
    expect(readPaymentReturnContext("org-two").paymentId).toBe("payment-2");
    expect(readPaymentReturnContext("org-three")).toBeNull();
  });

  it("restores only the token-free payment context after credentials are cleared", () => {
    const contextUser = {
      username: "customer",
      order_id: "order-1",
      payment_id: "payment-1",
      in_upgrade: true,
      payment_requires_internet: false,
    };
    storePaymentReturnContext(contextUser, {}, "default");
    const context = takePaymentReturnContext("default");
    context.auth_token = "expired-secret-token";

    restorePaymentReturnContext(context, "default");

    expect(readPaymentReturnContext("default")).toEqual({
      orgSlug: "default",
      username: "customer",
      orderId: "order-1",
      paymentId: "payment-1",
      inUpgrade: true,
      paymentRequiresInternet: false,
    });
    expect(
      sessionStorage.getItem("default_payment_return_context"),
    ).not.toContain("expired-secret-token");
  });

  it("uses only an allowlisted same-organization payment continuation", () => {
    expect(getPaymentLoginUrl("default", "success")).toBe(
      "/default/login?next=%2Fdefault%2Fpayment%2Fsuccess",
    );
    expect(getPaymentLoginUrl("default", "//evil.example")).toBe(
      "/default/login?next=%2Fdefault%2Fpayment%2Fprocessing",
    );
  });
});
