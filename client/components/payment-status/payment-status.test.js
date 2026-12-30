/* eslint-disable prefer-promise-reject-errors */
import {mount, shallow} from "enzyme";
import axios from "axios";
import React from "react";
import {act} from "react-dom/test-utils";
import {MemoryRouter, Route, Routes} from "react-router-dom";
import {Provider} from "react-redux";
import {applyMiddleware, createStore} from "redux";
import thunk from "redux-thunk";
import {toast} from "react-toastify";
import PropTypes from "prop-types";
import {Cookies} from "react-cookie";
import ShallowRenderer from "react-test-renderer/shallow";
import {t} from "ttag";
import LoadingContext, {loadingContextValue} from "../../utils/loading-context";
import getConfig from "../../utils/get-config";
import PaymentStatus from "./payment-status";
import ConnectedPaymentStatus from "./index";
import Loader from "../../utils/loader";
import tick from "../../utils/tick";
import validateToken, {
  handlePaymentAbuseDeactivated,
  handlePaymentStatusUnauthorized,
} from "../../utils/validate-token";
import loadTranslation from "../../utils/load-translation";
import cancelUpgradePlan from "../../utils/cancel-upgrade-plan";
import logError from "../../utils/log-error";
import {
  getGateways,
  selectGateway,
  clearPaymentReturnContext,
  paymentReconnectMacKey,
  readPaymentReturnContext,
  takePaymentReturnContext,
  storePaymentReturnContext,
} from "../../utils/payment";
import {sessionStorage} from "../../utils/storage";
import {clearCaptivePortalFlags} from "../../utils/synced-storage";
import PaymentGateway from "../payment-gateway";
import {SET_AUTHENTICATION_STATUS} from "../../constants/action-types";
import rootReducer from "../../reducers";

jest.mock("axios");
jest.mock("../../utils/get-config");
jest.mock("../../utils/validate-token", () => ({
  __esModule: true,
  default: jest.fn(),
  handlePaymentAbuseDeactivated: jest.fn(),
  handlePaymentStatusUnauthorized: jest.fn(),
}));
jest.mock("../../utils/load-translation");
jest.mock("../../utils/cancel-upgrade-plan");
jest.mock("../../utils/log-error");
jest.mock("../../utils/payment", () => {
  const actual = jest.requireActual("../../utils/payment");
  return {
    ...actual,
    getGateways: jest.fn(),
    selectGateway: jest.fn(),
  };
});

const defaultConfig = getConfig("default", true);
const createTestProps = (props) => ({
  orgSlug: "default",
  userData: {},
  setUserData: jest.fn(),
  page: defaultConfig.components.payment_status_page,
  cookies: new Cookies(),
  settings: {subscriptions: true, payment_requires_internet: true},
  logout: jest.fn(),
  authenticate: jest.fn(),
  navigate: jest.fn(),
  ...props,
});
const responseData = {
  response_code: "AUTH_TOKEN_VALIDATION_SUCCESSFUL",
  is_active: true,
  is_verified: false,
  method: "bank_card",
  email: "tester@test.com",
  phone_number: null,
  username: "tester",
  key: "b72dad1cca4807dc21c00b0b2f171d29415ac541",
  radius_user_token: "jwyVSZYOze16ej6cc1AW5cxhRjahesLzh1Tm2y0d",
  payment_return_url: "https://wifi.example.com/default/login?n=pay&sid=secret",
  first_name: "",
  last_name: "",
  birth_date: null,
  location: "",
};

// Legacy status responses have no order ID or attempt count, but are still
// authenticated payment outcomes rather than an unverified return URL.
const withLegacyOutcome = (props, reason) => ({
  ...props,
  isAuthenticated: props.isAuthenticated ?? true,
  userData: {
    ...props.userData,
    payment_id: props.userData.payment_id || "payment-1",
    auth_token:
      props.userData.auth_token || props.userData.key || responseData.key,
    payment_outcome: {
      status: "failed",
      payment_id: props.userData.payment_id || "payment-1",
      ...(reason && {reason}),
    },
  },
});

const withSuccessOutcome = (props) => ({
  ...props,
  isAuthenticated: true,
  userData: {
    ...props.userData,
    payment_id: props.userData.payment_id || "payment-1",
    auth_token:
      props.userData.auth_token || props.userData.key || responseData.key,
    payment_outcome: {
      status: "success",
      payment_id: props.userData.payment_id || "payment-1",
    },
  },
});

const createPaymentStatusStore = (userData, settings) =>
  createStore(
    rootReducer,
    {
      organization: {
        configuration: {
          ...defaultConfig,
          settings,
          userData,
          isAuthenticated: true,
        },
      },
      language: "en",
    },
    applyMiddleware(thunk),
  );

const mountConnectedPaymentStatus = (
  store,
  cookies,
  initialEntry = "/default/payment/failed",
  contextValue = loadingContextValue,
) =>
  mount(
    <Provider store={store}>
      <LoadingContext.Provider value={contextValue}>
        <MemoryRouter
          initialEntries={[initialEntry]}
          future={{v7_startTransition: true, v7_relativeSplatPath: true}}
        >
          <Routes>
            <Route
              path="/default/payment/:status"
              element={<ConnectedPaymentStatus cookies={cookies} />}
            />
            <Route
              path="/default/login"
              element={<div className="payment-login-destination">Login</div>}
            />
            <Route
              path="/default/payment/process"
              element={<div className="payment-process-destination">Process</div>}
            />
            <Route
              path="/default/status"
              element={<div className="payment-status-destination">Status</div>}
            />
          </Routes>
        </MemoryRouter>
      </LoadingContext.Provider>
    </Provider>,
  );

describe("<PaymentStatus /> rendering with placeholder translation tags", () => {
  const props = createTestProps({
    userData: responseData,
    params: {status: "failed"},
    isAuthenticated: true,
  });
  it("should render translation placeholder correctly", () => {
    const renderer = new ShallowRenderer();
    renderer.render(<PaymentStatus {...props} />);
    // ShallowRenderer skips componentDidMount; advance isTokenValid past null for markup
    renderer.getMountedInstance().resolvedStatus = "failed";
    renderer.getMountedInstance().setState({isTokenValid: true});
    const wrapper = renderer.getRenderOutput();
    expect(wrapper).toMatchSnapshot();
  });
});

describe("Test <PaymentStatus /> cases", () => {
  let props;
  let wrapper;
  let clipboardDescriptor;
  let execCommand;
  const originalLog = console.log;

  beforeEach(() => {
    props = createTestProps();
    PaymentStatus.contextTypes = {
      setLoading: PropTypes.func,
    };
    console.log = jest.fn();
    console.error = jest.fn();
    loadTranslation("en", "default");
    validateToken.mockClear();
    // Preserve browser APIs before individual tests replace them with mocks.
    clipboardDescriptor = Object.getOwnPropertyDescriptor(
      navigator,
      "clipboard",
    );
    execCommand = document.execCommand;
  });

  afterEach(() => {
    jest.useRealTimers();
    clearPaymentReturnContext("default");
    clearPaymentReturnContext();
    sessionStorage.removeItem("default_auth_token");
    sessionStorage.removeItem(paymentReconnectMacKey("default"));
    clearCaptivePortalFlags("default", new Cookies());
    // Restore browser APIs so test-specific mocks do not leak to later tests.
    if (clipboardDescriptor) {
      Object.defineProperty(navigator, "clipboard", clipboardDescriptor);
    } else {
      delete navigator.clipboard;
    }
    document.execCommand = execCommand;
    jest.clearAllMocks();
    jest.resetAllMocks();
    jest.restoreAllMocks();
    console.log = originalLog;
  });

  it("should render failed state", async () => {
    props = createTestProps({
      userData: {...responseData, payment_url: "https://payments.example/pay"},
      params: {status: "failed"},
    });
    storePaymentReturnContext(
      {in_upgrade: true, payment_requires_internet: false},
      {},
      props.orgSlug,
    );
    validateToken.mockReturnValue(true);
    props = withLegacyOutcome(props);
    wrapper = shallow(<PaymentStatus {...props} />, {
      context: loadingContextValue,
    });
    await tick();
    expect(wrapper).toMatchSnapshot();

    expect(wrapper.find(".payment-status-row-1").length).toEqual(1);
    expect(wrapper.find(".payment-status-row-2").length).toEqual(1);
    expect(wrapper.find(".payment-status-row-3").length).toEqual(1);
    expect(wrapper.find(".main-column .button.full").length).toEqual(2);
    expect(
      wrapper.find(".payment-status-row-3 .button").at(0).props().to,
    ).toEqual("/default/payment/draft");
    expect(wrapper.find(".payment-status-row-4 .button").length).toEqual(1);
    expect(wrapper.find("Navigate").length).toEqual(0);
    expect(takePaymentReturnContext(props.orgSlug)).toEqual({
      inUpgrade: true,
      paymentRequiresInternet: false,
    });
  });

  it("shows the generic warning and attempt count on the draft", async () => {
    props = createTestProps({
      userData: {
        ...responseData,
        payment_url: "https://payments.example/pay",
        remaining_payment_attempts: 1,
        payment_warning: "global_deactivation",
      },
      params: {status: "draft"},
      isAuthenticated: true,
    });
    validateToken.mockReturnValue(true);
    wrapper = shallow(<PaymentStatus {...props} />, {
      context: loadingContextValue,
    });
    await tick();
    expect(wrapper.text()).toContain(
      "You have 1 payment attempt left, including this one.",
    );
    expect(wrapper.text()).toContain(
      "Further unsuccessful payments may restrict your access to this service.",
    );
  });

  it("uses the configured attempt limit when the backend omits the count", async () => {
    props = createTestProps({
      userData: {
        ...responseData,
        payment_url: "https://payments.example/pay",
      },
      params: {status: "draft"},
      isAuthenticated: true,
      page: {...defaultConfig.components.payment_status_page, max_attempts: 3},
    });
    validateToken.mockReturnValue(true);
    wrapper = shallow(<PaymentStatus {...props} />, {
      context: loadingContextValue,
    });
    await tick();
    const instructionHtml = wrapper
      .find(".payment-instructions")
      .map((node) => Object.values(node.prop("dangerouslySetInnerHTML") || {})[0])
      .join(" ");
    expect(instructionHtml).toContain("3 attempts");
    expect(wrapper.find('Link[to="/default/status"]')).toHaveLength(1);
  });

  it("shows the same generic warning beside a direct retry", async () => {
    props = withLegacyOutcome(
      createTestProps({
        userData: {
          ...responseData,
          payment_url: "https://payments.example/pay",
          payment_warning: "global_deactivation",
        },
        params: {status: "failed"},
      }),
    );
    validateToken.mockReturnValue(true);
    wrapper = shallow(<PaymentStatus {...props} />, {
      context: loadingContextValue,
    });
    await tick();
    expect(wrapper.find(".payment-status-row-3")).toHaveLength(1);
    expect(wrapper.text()).toContain(
      "Further unsuccessful payments may restrict your access to this service.",
    );
  });

  it("hides the payment link and proceed action for a blocked draft", async () => {
    props = createTestProps({
      userData: {
        ...responseData,
        payment_url: "https://payments.example/pay",
        remaining_payment_attempts: 2,
        payment_blocked: true,
      },
      params: {status: "draft"},
      isAuthenticated: true,
    });
    validateToken.mockReturnValue(true);
    wrapper = shallow(<PaymentStatus {...props} />, {
      context: loadingContextValue,
    });
    await tick();
    expect(wrapper.find("#payment-link")).toHaveLength(0);
    expect(wrapper.find('Link[to="/default/status"]')).toHaveLength(0);
    expect(wrapper.text()).toContain(
      "Payments are temporarily unavailable. Please try again later.",
    );
  });

  it("checks the returned payment before validating an exhausted upgrade", async () => {
    const customer = {
      ...responseData,
      is_verified: true,
      method: "mobile_phone",
      in_upgrade: true,
      order_id: "order-1",
      payment_id: "payment-1",
      payment_url: "https://payments.example/pay",
      payment_requires_internet: false,
    };
    props = createTestProps({
      userData: customer,
      params: {status: "failed"},
      isAuthenticated: true,
    });
    storePaymentReturnContext(customer, props.settings, props.orgSlug);
    axios.mockResolvedValueOnce({
      status: 200,
      data: {
        status: "failed",
        order_id: "order-1",
        payment_id: "payment-1",
        remaining_payment_attempts: 0,
      },
    });
    validateToken.mockResolvedValue(true);
    wrapper = shallow(<PaymentStatus {...props} />, {
      context: loadingContextValue,
    });
    await tick();
    expect(axios).toHaveBeenCalledTimes(1);
    expect(validateToken).not.toHaveBeenCalled();
    expect(wrapper.find(".payment-status-row-3")).toHaveLength(0);
    expect(wrapper.text()).toContain(
      "You've used all payment attempts for this purchase.",
    );
    expect(wrapper.text()).not.toContain(
      "Payments are temporarily unavailable. Please try again later.",
    );
    validateToken.mockImplementation(async (cookies, slug, setUserData) => {
      setUserData({...customer, in_upgrade: false, payment_url: null});
      return true;
    });
    await wrapper.instance().backToStatus();
    expect(cancelUpgradePlan).not.toHaveBeenCalled();
    expect(props.setUserData).toHaveBeenLastCalledWith(
      expect.objectContaining({in_upgrade: false, payment_url: null}),
    );
  });

  it("explains a payment restriction even when the purchase has attempts left", async () => {
    const customer = {
      ...responseData,
      is_verified: true,
      in_upgrade: true,
      order_id: "order-1",
      payment_id: "payment-1",
      payment_url: "https://payments.example/pay",
      payment_requires_internet: false,
    };
    props = createTestProps({
      userData: customer,
      params: {status: "failed"},
      isAuthenticated: true,
    });
    storePaymentReturnContext(customer, props.settings, props.orgSlug);
    axios.mockResolvedValueOnce({
      status: 200,
      data: {
        status: "failed",
        order_id: "order-1",
        payment_id: "payment-1",
        remaining_payment_attempts: 2,
        payment_blocked: true,
        code: "payment_blocked",
      },
    });
    wrapper = shallow(<PaymentStatus {...props} />, {
      context: loadingContextValue,
    });
    await tick();
    expect(validateToken).not.toHaveBeenCalled();
    expect(wrapper.find(".payment-status-row-3")).toHaveLength(0);
    expect(wrapper.text()).toContain(
      "Payments are temporarily unavailable. Please try again later.",
    );
  });

  it("cancels a returned upgrade before token validation can prepare a retry", async () => {
    const customer = {
      ...responseData,
      is_verified: true,
      in_upgrade: true,
      order_id: "order-1",
      payment_id: "payment-1",
      payment_url: "https://payments.example/pay",
      payment_requires_internet: false,
    };
    props = createTestProps({
      userData: customer,
      params: {status: "cancelled"},
      isAuthenticated: true,
    });
    storePaymentReturnContext(customer, props.settings, props.orgSlug);
    axios.mockResolvedValueOnce({
      status: 200,
      data: {
        status: "failed",
        reason: "cancelled",
        order_id: "order-1",
        payment_id: "payment-1",
        remaining_payment_attempts: 1,
      },
    });
    cancelUpgradePlan.mockResolvedValue({});
    shallow(<PaymentStatus {...props} />, {context: loadingContextValue});
    await tick();
    expect(validateToken).not.toHaveBeenCalled();
    expect(cancelUpgradePlan).toHaveBeenCalledWith(
      "default",
      customer.key,
      undefined,
      "order-1",
    );
  });

  it("offers a status recheck while the gateway payment is waiting", async () => {
    const customer = {
      ...responseData,
      order_id: "order-1",
      payment_id: "payment-1",
      payment_requires_internet: false,
    };
    props = createTestProps({
      userData: customer,
      params: {status: "processing"},
      isAuthenticated: true,
    });
    storePaymentReturnContext(customer, props.settings, props.orgSlug);
    axios.mockResolvedValueOnce({status: 200, data: {status: "waiting"}});
    wrapper = shallow(<PaymentStatus {...props} />, {
      context: loadingContextValue,
    });
    await tick();
    expect(validateToken).not.toHaveBeenCalled();
    expect(wrapper.text()).toContain(
      "Your payment is being processed. Please check again.",
    );
  });

  it("retains the returned payment context so a failed page can be refreshed", async () => {
    const customer = {
      ...responseData,
      order_id: "order-1",
      payment_id: "payment-1",
      payment_requires_internet: false,
    };
    props = createTestProps({
      userData: customer,
      params: {status: "failed"},
      isAuthenticated: true,
    });
    storePaymentReturnContext(customer, props.settings, props.orgSlug);
    axios.mockResolvedValueOnce({
      status: 200,
      data: {
        status: "failed",
        order_id: "order-1",
        payment_id: "payment-1",
        remaining_payment_attempts: 1,
      },
    });
    validateToken.mockResolvedValue(true);
    shallow(<PaymentStatus {...props} />, {context: loadingContextValue});
    await tick();
    expect(takePaymentReturnContext(props.orgSlug)).toEqual(
      expect.objectContaining({paymentId: "payment-1", orderId: "order-1"}),
    );
  });

  it("does not infer a payment outcome from a return URL without context", async () => {
    props = createTestProps({
      userData: {
        ...responseData,
        payment_url: "https://payments.example/other-purchase",
      },
      params: {status: "failed"},
      isAuthenticated: true,
    });
    wrapper = shallow(<PaymentStatus {...props} />, {
      context: loadingContextValue,
    });
    await tick();
    expect(validateToken).not.toHaveBeenCalled();
    expect(wrapper.text()).toContain(
      "Your payment status is not available yet. Please check again.",
    );
    expect(wrapper.find(".payment-status-row-3")).toHaveLength(0);
  });

  it("does not look up a payment return for another organization", async () => {
    const customer = {
      ...responseData,
      payment_id: "payment-1",
      payment_requires_internet: false,
    };
    props = createTestProps({
      userData: customer,
      params: {status: "success"},
      isAuthenticated: true,
    });
    storePaymentReturnContext(customer, props.settings, "other-org");
    wrapper = shallow(<PaymentStatus {...props} />, {
      context: loadingContextValue,
    });
    await tick();

    expect(axios).not.toHaveBeenCalled();
    expect(validateToken).not.toHaveBeenCalled();
    expect(wrapper.text()).toContain(
      "Your payment status is not available yet. Please check again.",
    );
  });

  it("does not look up a payment return for another buyer", async () => {
    const customer = {
      ...responseData,
      payment_id: "payment-1",
      payment_requires_internet: false,
    };
    props = createTestProps({
      userData: {...customer, username: "current-buyer"},
      params: {status: "success"},
      isAuthenticated: true,
    });
    storePaymentReturnContext(
      {...customer, username: "previous-buyer"},
      props.settings,
      props.orgSlug,
    );
    wrapper = shallow(<PaymentStatus {...props} />, {
      context: loadingContextValue,
    });
    await tick();

    expect(axios).not.toHaveBeenCalled();
    expect(validateToken).not.toHaveBeenCalled();
    expect(wrapper.text()).toContain(
      "Your payment status is not available yet. Please check again.",
    );
  });

  it("restores a cold payment return from its organization-scoped context", async () => {
    const customer = {
      ...responseData,
      is_verified: true,
      method: "mobile_phone",
      in_upgrade: true,
      order_id: "order-1",
      payment_id: "payment-1",
      payment_requires_internet: false,
    };
    props = createTestProps({
      userData: {},
      params: {status: "success"},
      isAuthenticated: true,
    });
    sessionStorage.setItem("default_auth_token", "fixture-session-token");
    storePaymentReturnContext(customer, props.settings, props.orgSlug);
    axios.mockResolvedValueOnce({
      status: 200,
      data: {
        status: "success",
        order_id: "order-1",
        payment_id: "payment-1",
      },
    });
    wrapper = shallow(<PaymentStatus {...props} />, {
      context: loadingContextValue,
      disableLifecycleMethods: true,
    });
    validateToken.mockImplementation(async (_cookies, _org, setUserData) => {
      const validatedUser = {
        ...customer,
        in_upgrade: undefined,
        radius_user_token: "refreshed-radius-token",
      };
      setUserData(validatedUser);
      wrapper.setProps({userData: validatedUser});
      return true;
    });

    await wrapper.instance().componentDidMount();

    expect(axios).toHaveBeenCalledTimes(1);
    expect(validateToken).toHaveBeenCalled();
    expect(props.setUserData).not.toHaveBeenCalledWith(
      expect.objectContaining({mustLogout: true}),
    );
  });

  it("confirms an older return without replacing a newer connected purchase", async () => {
    const settings = {subscriptions: true, payment_requires_internet: false};
    const oldPurchase = {
      ...responseData,
      auth_token: "current-auth-token",
      is_verified: true,
      method: "bank_card",
      in_upgrade: true,
      order_id: "old-order",
      payment_id: "old-payment",
      payment_requires_internet: true,
    };
    const newerPurchase = {
      ...oldPurchase,
      in_upgrade: false,
      order_id: "new-order",
      payment_id: "new-payment",
      payment_gateway: "new-gateway",
      payment_url: "https://payments.example/new-payment",
      payment_return_url: "https://payments.example/new-return",
      payment_requires_internet: false,
      payment_outcome: {
        status: "failed",
        order_id: "new-order",
        payment_id: "new-payment",
        remaining_payment_attempts: 2,
      },
    };
    storePaymentReturnContext(
      oldPurchase,
      settings,
      "default",
      "aa:bb:cc:dd:ee:ff",
    );
    const store = createPaymentStatusStore(newerPurchase, settings);
    axios.mockResolvedValueOnce({
      status: 200,
      data: {
        status: "success",
        order_id: "old-order",
        payment_id: "old-payment",
      },
    });
    validateToken.mockImplementation(
      async (_cookies, _orgSlug, updateUserData) => {
        updateUserData({
          ...responseData,
          auth_token: "refreshed-auth-token",
          is_verified: true,
          method: "bank_card",
        });
        return true;
      },
    );

    wrapper = mountConnectedPaymentStatus(
      store,
      new Cookies(),
      "/default/payment/success",
    );
    await act(async () => {
      await tick();
      await tick();
    });
    wrapper.update();

    const {userData} = store.getState().organization.configuration;
    expect(userData).toEqual(
      expect.objectContaining({
        order_id: "new-order",
        payment_id: "new-payment",
        payment_gateway: "new-gateway",
        payment_url: "https://payments.example/new-payment",
        payment_return_url: "https://payments.example/new-return",
        payment_outcome: newerPurchase.payment_outcome,
        mustLogout: true,
        repeatLogin: true,
      }),
    );
    expect(userData.payment_outcome).not.toEqual(
      expect.objectContaining({payment_id: "old-payment"}),
    );
    expect(sessionStorage.getItem(paymentReconnectMacKey("default"))).toBe(
      "aa:bb:cc:dd:ee:ff",
    );
    expect(wrapper.find(".payment-status-destination")).toHaveLength(1);
    wrapper.unmount();
  });

  it("does not reconnect for an older reconciliation receipt beside a newer purchase", async () => {
    const settings = {subscriptions: true, payment_requires_internet: false};
    const oldPurchase = {
      ...responseData,
      auth_token: "current-auth-token",
      is_verified: true,
      method: "bank_card",
      in_upgrade: true,
      order_id: "old-order",
      payment_id: "old-payment",
      payment_requires_internet: true,
    };
    const newerPurchase = {
      ...oldPurchase,
      in_upgrade: false,
      order_id: "new-order",
      payment_id: "new-payment",
      payment_gateway: "new-gateway",
      payment_url: "https://payments.example/new-payment",
      payment_return_url: "https://payments.example/new-return",
      payment_requires_internet: false,
      payment_outcome: {
        status: "failed",
        order_id: "new-order",
        payment_id: "new-payment",
        remaining_payment_attempts: 2,
      },
    };
    storePaymentReturnContext(
      oldPurchase,
      settings,
      "default",
      "aa:bb:cc:dd:ee:ff",
    );
    const store = createPaymentStatusStore(newerPurchase, settings);
    axios.mockResolvedValueOnce({
      status: 200,
      data: {
        status: "success",
        order_id: "old-order",
        payment_id: "old-payment",
        reconciliation_required: true,
      },
    });
    validateToken.mockImplementation(
      async (_cookies, _orgSlug, updateUserData) => {
        updateUserData({
          ...responseData,
          auth_token: "refreshed-auth-token",
          is_verified: true,
          method: "bank_card",
        });
        return true;
      },
    );

    wrapper = mountConnectedPaymentStatus(
      store,
      new Cookies(),
      "/default/payment/success",
    );
    await act(async () => {
      await tick();
      await tick();
    });
    wrapper.update();

    const {userData} = store.getState().organization.configuration;
    expect(userData).toEqual(
      expect.objectContaining({
        order_id: "new-order",
        payment_id: "new-payment",
        payment_url: "https://payments.example/new-payment",
        payment_return_url: "https://payments.example/new-return",
        payment_outcome: newerPurchase.payment_outcome,
      }),
    );
    expect(userData).not.toEqual(
      expect.objectContaining({
        mustLogout: true,
        repeatLogin: true,
      }),
    );
    expect(
      sessionStorage.getItem(paymentReconnectMacKey("default")),
    ).toBeNull();
    expect(wrapper.text()).toContain(
      "Your payment was received and requires review. Please contact support.",
    );
    wrapper.unmount();
  });

  it("refreshes a same-order retry after an older payment succeeds", async () => {
    const settings = {subscriptions: true, payment_requires_internet: false};
    const currentPurchase = {
      ...responseData,
      auth_token: "current-auth-token",
      is_verified: true,
      method: "mobile_phone",
      in_upgrade: true,
      order_id: "order-1",
      payment_id: "retry-payment",
      payment_gateway: "online",
      payment_url: "https://payments.example/retry",
      payment_return_url: "https://payments.example/retry-return",
      payment_requires_internet: true,
      remaining_payment_attempts: 1,
    };
    storePaymentReturnContext(
      {...currentPurchase, payment_id: "old-payment"},
      settings,
      "default",
    );
    const store = createPaymentStatusStore(currentPurchase, settings);
    axios.mockResolvedValueOnce({
      status: 200,
      data: {
        status: "success",
        order_id: "order-1",
        payment_id: "old-payment",
      },
    });
    validateToken.mockImplementation(
      async (_cookies, _orgSlug, setValidatedUserData) => {
        setValidatedUserData({
          ...responseData,
          username: currentPurchase.username,
          auth_token: "current-auth-token",
          is_verified: true,
          in_upgrade: false,
          order_id: null,
          payment_id: null,
          payment_gateway: null,
          payment_url: null,
          payment_return_url: null,
        });
        return true;
      },
    );

    wrapper = mountConnectedPaymentStatus(
      store,
      new Cookies(),
      "/default/payment/success",
    );
    await act(async () => {
      await tick();
      await tick();
    });
    wrapper.update();

    expect(store.getState().organization.configuration.userData).toEqual(
      expect.objectContaining({
        order_id: null,
        payment_id: null,
        payment_gateway: null,
        payment_url: null,
        payment_return_url: null,
      }),
    );
    expect(wrapper.find(".payment-status-row-3")).toHaveLength(0);
    wrapper.unmount();
  });

  it("keeps an older failed return from cancelling the newer purchase", async () => {
    const settings = {subscriptions: true, payment_requires_internet: false};
    const oldPurchase = {
      ...responseData,
      auth_token: "current-auth-token",
      is_verified: true,
      in_upgrade: true,
      order_id: "old-order",
      payment_id: "old-payment",
      payment_requires_internet: true,
    };
    const newerPurchase = {
      ...oldPurchase,
      order_id: "new-order",
      payment_id: "new-payment",
      payment_gateway: "new-gateway",
      payment_url: "https://payments.example/new-payment",
      payment_return_url: "https://payments.example/new-return",
    };
    storePaymentReturnContext(oldPurchase, settings, "default");
    const store = createPaymentStatusStore(newerPurchase, settings);
    axios.mockResolvedValueOnce({
      status: 200,
      data: {
        status: "failed",
        reason: "cancelled",
        order_id: "old-order",
        payment_id: "old-payment",
        remaining_payment_attempts: 1,
      },
    });

    wrapper = mountConnectedPaymentStatus(
      store,
      new Cookies(),
      "/default/payment/cancelled",
    );
    await act(async () => {
      await tick();
      await tick();
    });
    wrapper.update();

    expect(cancelUpgradePlan).not.toHaveBeenCalled();
    expect(validateToken).not.toHaveBeenCalled();
    expect(readPaymentReturnContext("default")).toEqual(
      expect.objectContaining({
        orderId: "old-order",
        paymentId: "old-payment",
      }),
    );
    expect(store.getState().organization.configuration.userData).toEqual(
      newerPurchase,
    );
    expect(wrapper.find("Router").prop("location").pathname).toBe(
      "/default/status",
    );
    wrapper.unmount();
  });

  it("checks an older attempt from the same order and offers the current payment", async () => {
    const settings = {subscriptions: true, payment_requires_internet: false};
    const currentPurchase = {
      ...responseData,
      auth_token: "current-auth-token",
      is_verified: true,
      in_upgrade: true,
      order_id: "order-1",
      payment_id: "retry-payment",
      payment_gateway: "current-gateway",
      payment_url: "https://payments.example/current-payment",
      payment_return_url: "https://wifi.example/current-return",
      payment_requires_internet: false,
      remaining_payment_attempts: 2,
      payment_outcome: {
        status: "failed",
        order_id: "order-1",
        payment_id: "old-payment",
        remaining_payment_attempts: 1,
      },
    };
    storePaymentReturnContext(
      {
        ...currentPurchase,
        payment_id: "old-payment",
      },
      settings,
      "default",
    );
    axios.mockResolvedValueOnce({
      status: 200,
      data: {
        status: "failed",
        reason: "cancelled",
        order_id: "order-1",
        payment_id: "old-payment",
        remaining_payment_attempts: 2,
      },
    });
    props = createTestProps({
      userData: currentPurchase,
      settings,
      params: {status: "success"},
      isAuthenticated: true,
    });
    wrapper = shallow(<PaymentStatus {...props} />, {
      context: loadingContextValue,
    });
    await tick();

    expect(axios).toHaveBeenCalledTimes(1);
    expect(cancelUpgradePlan).not.toHaveBeenCalled();
    expect(props.setUserData).not.toHaveBeenCalled();
    expect(wrapper.text()).toContain(
      "You have 2 payment attempts left for this purchase.",
    );
    expect(wrapper.find(".payment-status-row-3 .button").prop("to")).toBe(
      "/default/payment/process",
    );
    wrapper.unmount();
  });

  it("does not offer a cached same-order retry after the outcome closes the order", async () => {
    const settings = {subscriptions: true, payment_requires_internet: false};
    const currentPurchase = {
      ...responseData,
      auth_token: "current-auth-token",
      is_verified: true,
      in_upgrade: true,
      order_id: "order-1",
      payment_id: "retry-payment",
      payment_gateway: "online",
      payment_url: "https://payments.example/retry",
      payment_requires_internet: true,
      remaining_payment_attempts: 2,
    };
    storePaymentReturnContext(
      {...currentPurchase, payment_id: "old-payment"},
      settings,
      "default",
    );
    axios.mockResolvedValueOnce({
      status: 200,
      data: {
        status: "failed",
        reason: "declined",
        order_id: "order-1",
        payment_id: "old-payment",
        remaining_payment_attempts: 0,
      },
    });
    props = createTestProps({
      userData: currentPurchase,
      settings,
      params: {status: "failed"},
      isAuthenticated: true,
    });
    wrapper = shallow(<PaymentStatus {...props} />, {
      context: loadingContextValue,
    });
    await tick();

    expect(wrapper.find(".payment-status-row-3")).toHaveLength(0);
    expect(wrapper.text()).toContain(
      "You've used all payment attempts for this purchase.",
    );
    wrapper.unmount();
  });

  it("checks an older same-order success and preserves the current purchase", async () => {
    const settings = {subscriptions: true, payment_requires_internet: false};
    const currentPurchase = {
      ...responseData,
      auth_token: "current-auth-token",
      is_verified: true,
      order_id: "order-1",
      payment_id: "retry-payment",
      payment_gateway: "current-gateway",
      payment_url: "https://payments.example/current-payment",
      payment_return_url: "https://wifi.example/current-return",
      payment_requires_internet: false,
      remaining_payment_attempts: 2,
      payment_outcome: {
        status: "failed",
        order_id: "order-1",
        payment_id: "retry-payment",
        remaining_payment_attempts: 2,
      },
    };
    storePaymentReturnContext(
      {
        ...currentPurchase,
        payment_id: "old-payment",
      },
      settings,
      "default",
      "aa:bb:cc:dd:ee:ff",
    );
    const store = createPaymentStatusStore(currentPurchase, settings);
    axios.mockResolvedValueOnce({
      status: 200,
      data: {
        status: "success",
        order_id: "order-1",
        payment_id: "old-payment",
        reconciliation_required: true,
      },
    });
    validateToken.mockImplementation(
      async (_cookies, _orgSlug, updateUserData) => {
        updateUserData({
          ...responseData,
          auth_token: "refreshed-auth-token",
          is_verified: true,
        });
        return true;
      },
    );

    wrapper = mountConnectedPaymentStatus(
      store,
      new Cookies(),
      "/default/payment/success",
    );
    await act(async () => {
      await tick();
      await tick();
    });
    wrapper.update();

    const {userData} = store.getState().organization.configuration;
    expect(axios).toHaveBeenCalledTimes(1);
    expect(userData).toEqual(
      expect.objectContaining({
        order_id: "order-1",
        payment_id: "retry-payment",
        payment_gateway: "current-gateway",
        payment_url: "https://payments.example/current-payment",
        payment_return_url: "https://wifi.example/current-return",
        remaining_payment_attempts: 2,
        payment_outcome: currentPurchase.payment_outcome,
      }),
    );
    expect(userData).not.toEqual(
      expect.objectContaining({
        mustLogin: true,
        mustLogout: true,
        repeatLogin: true,
      }),
    );
    expect(
      sessionStorage.getItem(paymentReconnectMacKey("default")),
    ).toBeNull();
    expect(wrapper.text()).toContain(
      "Your payment was received and requires review. Please contact support.",
    );
    wrapper.unmount();
  });

  it("preserves a newer return context when an older status lookup finishes", async () => {
    let resolvePayment;
    const oldPurchase = {
      ...responseData,
      order_id: "old-order",
      payment_id: "old-payment",
      payment_requires_internet: false,
    };
    const newerPurchase = {
      ...oldPurchase,
      order_id: "new-order",
      payment_id: "new-payment",
      payment_url: "https://payments.example/new-payment",
    };
    props = createTestProps({
      userData: newerPurchase,
      params: {status: "success"},
      isAuthenticated: true,
    });
    storePaymentReturnContext(oldPurchase, props.settings, props.orgSlug);
    axios.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolvePayment = resolve;
        }),
    );
    wrapper = shallow(<PaymentStatus {...props} />, {
      context: loadingContextValue,
      disableLifecycleMethods: true,
    });

    const pendingStatus = wrapper.instance().componentDidMount();
    storePaymentReturnContext(newerPurchase, props.settings, props.orgSlug);
    resolvePayment({
      status: 200,
      data: {
        status: "success",
        order_id: "old-order",
        payment_id: "old-payment",
      },
    });
    await pendingStatus;

    expect(readPaymentReturnContext("default")).toEqual(
      expect.objectContaining({
        orderId: "new-order",
        paymentId: "new-payment",
      }),
    );
    expect(props.setUserData).not.toHaveBeenCalled();
    expect(validateToken).not.toHaveBeenCalled();
    expect(props.navigate).not.toHaveBeenCalled();
  });

  it("keeps the current connected payment outcome on a normal success return", async () => {
    const settings = {subscriptions: true, payment_requires_internet: false};
    const currentPurchase = {
      ...responseData,
      auth_token: "current-auth-token",
      is_verified: true,
      order_id: "current-order",
      payment_id: "current-payment",
      payment_requires_internet: false,
    };
    storePaymentReturnContext(currentPurchase, settings, "default");
    const store = createPaymentStatusStore(currentPurchase, settings);
    axios.mockResolvedValueOnce({
      status: 200,
      data: {
        status: "success",
        order_id: "current-order",
        payment_id: "current-payment",
      },
    });
    validateToken.mockImplementation(
      async (_cookies, _orgSlug, updateUserData) => {
        updateUserData({
          ...responseData,
          auth_token: "refreshed-auth-token",
          is_verified: true,
          order_id: "current-order",
          payment_id: "current-payment",
        });
        return true;
      },
    );

    wrapper = mountConnectedPaymentStatus(
      store,
      new Cookies(),
      "/default/payment/success",
    );
    await act(async () => {
      await tick();
      await tick();
    });
    wrapper.update();

    expect(
      store.getState().organization.configuration.userData.payment_outcome,
    ).toEqual(
      expect.objectContaining({
        status: "success",
        order_id: "current-order",
        payment_id: "current-payment",
      }),
    );
    expect(wrapper.find(".payment-status-destination")).toHaveLength(1);
    wrapper.unmount();
  });

  it("does not accept a payment outcome for another order", async () => {
    const customer = {
      ...responseData,
      order_id: "old-order",
      payment_id: "payment-1",
      payment_requires_internet: false,
    };
    props = createTestProps({
      userData: customer,
      params: {status: "success"},
      isAuthenticated: true,
    });
    storePaymentReturnContext(customer, props.settings, props.orgSlug);
    axios.mockResolvedValueOnce({
      status: 200,
      data: {
        status: "success",
        payment_id: "payment-1",
        order_id: "new-order",
      },
    });
    wrapper = shallow(<PaymentStatus {...props} />, {
      context: loadingContextValue,
    });
    await tick();

    expect(validateToken).not.toHaveBeenCalled();
    expect(wrapper.text()).toContain(
      "Your payment status is not available yet. Please check again.",
    );
    expect(props.navigate).not.toHaveBeenCalled();
  });

  it("does not accept a payment response for another payment", async () => {
    const customer = {
      ...responseData,
      order_id: "order-1",
      payment_id: "payment-1",
      payment_requires_internet: false,
    };
    props = createTestProps({
      userData: customer,
      params: {status: "success"},
      isAuthenticated: true,
    });
    storePaymentReturnContext(customer, props.settings, props.orgSlug);
    axios.mockResolvedValueOnce({
      status: 200,
      data: {
        status: "success",
        payment_id: "another-payment",
        order_id: "order-1",
      },
    });
    wrapper = shallow(<PaymentStatus {...props} />, {
      context: loadingContextValue,
    });
    await tick();

    expect(validateToken).not.toHaveBeenCalled();
    expect(props.setUserData).not.toHaveBeenCalled();
    expect(wrapper.text()).toContain(
      "Your payment status is not available yet. Please check again.",
    );
    expect(props.navigate).not.toHaveBeenCalled();
  });

  it("does not accept a cached success outcome for an unauthenticated return", async () => {
    props = createTestProps({
      userData: {
        ...responseData,
        payment_outcome: {status: "success", payment_id: "payment-1"},
      },
      params: {status: "success"},
      isAuthenticated: false,
    });
    wrapper = shallow(<PaymentStatus {...props} />, {
      context: loadingContextValue,
    });
    await tick();
    expect(validateToken).not.toHaveBeenCalled();
    expect(wrapper.find("Navigate").prop("to")).toBe("/default/status");
  });

  it("checks the current payment when a reused route has a stale success outcome", async () => {
    const customer = {
      ...responseData,
      order_id: "new-order",
      payment_id: "new-payment",
      payment_outcome: {status: "success", payment_id: "old-payment"},
    };
    props = createTestProps({
      userData: customer,
      params: {status: "draft"},
      isAuthenticated: true,
    });
    validateToken.mockResolvedValue(true);
    wrapper = shallow(<PaymentStatus {...props} />, {
      context: loadingContextValue,
    });
    await tick();

    storePaymentReturnContext(customer, props.settings, props.orgSlug);
    axios.mockResolvedValueOnce({
      status: 200,
      data: {status: "waiting", payment_id: "new-payment"},
    });
    wrapper.setProps({params: {status: "success"}});
    await tick();

    expect(axios).toHaveBeenCalledTimes(1);
    expect(axios).toHaveBeenCalledWith(
      expect.objectContaining({
        url: expect.stringContaining("new-payment"),
      }),
    );
    expect(validateToken).toHaveBeenCalledTimes(1);
    expect(props.navigate).toHaveBeenCalledWith("/default/payment/processing", {
      replace: true,
    });
  });

  it("clears credentials and shows support guidance when return status is deactivated", async () => {
    const detail =
      "Your account was deactivated after repeated failed payments.";
    const customer = {
      ...responseData,
      payment_id: "payment-1",
      payment_requires_internet: false,
    };
    props = createTestProps({
      userData: customer,
      params: {status: "success"},
      isAuthenticated: true,
    });
    storePaymentReturnContext(customer, props.settings, props.orgSlug);
    axios.mockRejectedValueOnce({
      response: {
        status: 403,
        data: {code: "payment_abuse_deactivated", detail},
      },
    });
    wrapper = shallow(<PaymentStatus {...props} />, {
      context: loadingContextValue,
    });
    await tick();

    expect(handlePaymentAbuseDeactivated).toHaveBeenCalledWith(
      {code: "payment_abuse_deactivated", detail},
      props.cookies,
      props.orgSlug,
      props.logout,
      props.setUserData,
    );
    expect(props.navigate).toHaveBeenCalledWith(
      "/default/login?next=%2Fdefault%2Fpayment%2Fsuccess",
    );
    expect(validateToken).not.toHaveBeenCalled();
  });

  it("checks a processing payment again when the customer asks", async () => {
    jest.useFakeTimers();
    const customer = {
      ...responseData,
      is_verified: true,
      in_upgrade: true,
      payment_id: "payment-1",
      payment_requires_internet: false,
    };
    props = createTestProps({
      userData: customer,
      params: {status: "processing"},
      isAuthenticated: true,
    });
    storePaymentReturnContext(customer, props.settings, props.orgSlug);
    axios
      .mockResolvedValueOnce({
        status: 200,
        data: {status: "processing", payment_id: "payment-1"},
      })
      .mockResolvedValueOnce({
        status: 200,
        data: {
          status: "success",
          payment_id: "payment-1",
          reconciliation_required: true,
        },
      });
    wrapper = shallow(<PaymentStatus {...props} />, {
      context: loadingContextValue,
      disableLifecycleMethods: true,
    });

    await wrapper.instance().componentDidMount();
    expect(wrapper.text()).toContain(
      "Your payment is being processed. Please check again.",
    );
    expect(validateToken).not.toHaveBeenCalled();
    await jest.advanceTimersByTimeAsync(80000);
    expect(axios).toHaveBeenCalledTimes(1);
    wrapper.find("button").simulate("click");
    await jest.advanceTimersByTimeAsync(0);

    expect(props.navigate).toHaveBeenCalledWith("/default/payment/success");
    expect(props.setUserData).toHaveBeenCalledWith(
      expect.objectContaining({
        payment_outcome: {
          status: "success",
          payment_id: "payment-1",
          reconciliation_required: true,
        },
      }),
    );
  });
  it("allows a manual processing status check to resolve as failed", async () => {
    const customer = {
      ...responseData,
      payment_id: "payment-1",
      payment_requires_internet: false,
    };
    props = createTestProps({
      userData: customer,
      params: {status: "processing"},
      isAuthenticated: true,
    });
    storePaymentReturnContext(customer, props.settings, props.orgSlug);
    axios
      .mockResolvedValueOnce({
        status: 200,
        data: {status: "processing", payment_id: "payment-1"},
      })
      .mockResolvedValueOnce({
        status: 200,
        data: {status: "failed", payment_id: "payment-1"},
      });
    wrapper = shallow(<PaymentStatus {...props} />, {
      context: loadingContextValue,
      disableLifecycleMethods: true,
    });

    await wrapper.instance().componentDidMount();
    wrapper.find("button").simulate("click");
    await tick();

    expect(axios).toHaveBeenCalledTimes(2);
    expect(props.navigate).toHaveBeenCalledWith("/default/payment/failed");
    expect(props.setUserData).toHaveBeenCalledWith(
      expect.objectContaining({
        payment_outcome: {status: "failed", payment_id: "payment-1"},
      }),
    );
  });

  it("does not reconnect the portal for a confirmed payment needing reconciliation", async () => {
    const customer = {
      ...responseData,
      is_verified: true,
      in_upgrade: true,
      payment_id: "payment-1",
      payment_requires_internet: true,
      payment_outcome: {
        status: "success",
        payment_id: "payment-1",
        reconciliation_required: true,
      },
    };
    props = createTestProps({
      userData: customer,
      params: {status: "success"},
      isAuthenticated: true,
    });
    storePaymentReturnContext(customer, props.settings, props.orgSlug);
    validateToken.mockResolvedValue(true);
    wrapper = shallow(<PaymentStatus {...props} />, {
      context: loadingContextValue,
      disableLifecycleMethods: true,
    });

    await wrapper.instance().componentDidMount();

    expect(props.setUserData).not.toHaveBeenCalledWith(
      expect.objectContaining({
        mustLogin: expect.anything(),
        mustLogout: expect.anything(),
        repeatLogin: expect.anything(),
      }),
    );
    expect(wrapper.text()).toContain(
      "Your payment was received and requires review. Please contact support.",
    );
  });

  it("does not reconnect for a successful payment-status reconciliation receipt", async () => {
    const customer = {
      ...responseData,
      is_verified: true,
      in_upgrade: true,
      payment_id: "payment-1",
      payment_requires_internet: true,
    };
    props = createTestProps({
      userData: customer,
      params: {status: "success"},
      isAuthenticated: true,
    });
    storePaymentReturnContext(customer, props.settings, props.orgSlug);
    axios.mockResolvedValueOnce({
      status: 200,
      data: {
        status: "success",
        payment_id: "payment-1",
        reconciliation_required: true,
      },
    });
    validateToken.mockResolvedValue(true);
    wrapper = shallow(<PaymentStatus {...props} />, {
      context: loadingContextValue,
      disableLifecycleMethods: true,
    });

    await wrapper.instance().componentDidMount();

    expect(wrapper.text()).toContain(
      "Your payment was received and requires review. Please contact support.",
    );
    expect(props.setUserData).not.toHaveBeenCalledWith(
      expect.objectContaining({
        mustLogin: expect.anything(),
        mustLogout: expect.anything(),
        repeatLogin: expect.anything(),
      }),
    );
  });

  it("redirects an older failed return instead of retrying the current purchase", async () => {
    props = createTestProps({
      userData: {
        ...responseData,
        is_verified: true,
        method: "mobile_phone",
        in_upgrade: true,
        order_id: "new-order",
        payment_url: "https://payments.example/new-order",
        payment_outcome: {
          status: "failed",
          order_id: "old-order",
          payment_id: "old-payment",
          remaining_payment_attempts: 1,
        },
      },
      params: {status: "failed"},
      isAuthenticated: true,
    });
    validateToken.mockResolvedValue(true);
    storePaymentReturnContext(
      {
        ...responseData,
        in_upgrade: true,
        order_id: "old-order",
        payment_id: "old-payment",
        payment_requires_internet: false,
      },
      props.settings,
      props.orgSlug,
    );
    axios.mockResolvedValueOnce({
      status: 200,
      data: {
        status: "failed",
        reason: "declined",
        order_id: "old-order",
        payment_id: "old-payment",
      },
    });
    wrapper = shallow(<PaymentStatus {...props} />, {
      context: loadingContextValue,
    });
    await tick();
    expect(wrapper.find(".payment-status-row-3")).toHaveLength(0);
    expect(wrapper.find("Navigate").prop("to")).toBe("/default/status");
    expect(props.setUserData).not.toHaveBeenCalled();
  });

  it("does not offer retry when a remaining attempt has no prepared URL", async () => {
    props = createTestProps({
      userData: {
        ...responseData,
        payment_id: "payment-1",
        payment_url: null,
        order_id: "order-1",
        payment_outcome: {
          status: "failed",
          order_id: "order-1",
          payment_id: "payment-1",
          remaining_payment_attempts: 1,
        },
      },
      params: {status: "failed"},
      isAuthenticated: true,
    });
    validateToken.mockResolvedValue(true);
    wrapper = shallow(<PaymentStatus {...props} />, {
      context: loadingContextValue,
    });
    await tick();
    expect(wrapper.find(".payment-status-row-3")).toHaveLength(0);
    expect(wrapper.text()).toContain(
      "We couldn't prepare another payment. Please try again later or contact support.",
    );
  });

  it("acknowledges a payment requiring reconciliation without claiming success", async () => {
    props = createTestProps({
      userData: {
        ...responseData,
        payment_id: "payment-1",
        payment_outcome: {
          status: "success",
          payment_id: "payment-1",
          reconciliation_required: true,
        },
      },
      params: {status: "success"},
      isAuthenticated: true,
    });
    validateToken.mockResolvedValue(true);
    wrapper = shallow(<PaymentStatus {...props} />, {
      context: loadingContextValue,
    });
    await tick();
    expect(wrapper.text()).toContain(
      "Your payment was received and requires review. Please contact support.",
    );
    expect(props.setUserData).not.toHaveBeenCalled();
  });

  it("selects a gateway only after the user proceeds", async () => {
    const payment = {
      payment_id: "payment-id",
      payment_gateway: null,
      payment_requires_internet: null,
      payment_url: "https://payments.example/select",
    };
    getGateways.mockResolvedValue({
      ...payment,
      gateways: [{key: "offline", label: "Pay at a retailer"}],
    });
    props = createTestProps({
      userData: {...responseData, ...payment, is_verified: false},
      params: {status: "gateway"},
    });
    validateToken.mockReturnValue(true);
    wrapper = shallow(<PaymentStatus {...props} />, {
      context: loadingContextValue,
    });
    await tick();
    const selector = wrapper.find(PaymentGateway);
    expect(selector).toHaveLength(1);
    expect(selectGateway).not.toHaveBeenCalled();
    selector.prop("onSelect")("offline");
    expect(selectGateway).not.toHaveBeenCalled();
    selectGateway.mockResolvedValue({
      ...payment,
      payment_gateway: "offline",
      payment_requires_internet: false,
      payment_url: "https://payments.example/process",
    });
    await selector.prop("onProceed")();
    expect(selectGateway).toHaveBeenCalledWith(
      "default",
      "payment-id",
      "offline",
      responseData.auth_token || responseData.key,
      props.language,
    );
    expect(props.setUserData).toHaveBeenCalledWith({
      ...props.userData,
      payment_gateway: "offline",
      payment_requires_internet: false,
      payment_url: "https://payments.example/process",
    });
    expect(props.navigate).toHaveBeenCalledWith("/default/payment/process");
    expect(props.authenticate).not.toHaveBeenCalled();
  });

  it("updates the attempt count when gateway details have not changed", async () => {
    const payment = {
      payment_id: "payment-id",
      order_id: "order-id",
      payment_gateway: null,
      payment_requires_internet: null,
      payment_url: "https://payments.example/select",
      remaining_payment_attempts: 2,
    };
    props = createTestProps({
      userData: {...responseData, ...payment},
      params: {status: "gateway"},
    });
    getGateways.mockResolvedValue({
      ...payment,
      remaining_payment_attempts: 1,
      gateways: [{key: "offline", label: "Pay at a retailer"}],
    });
    wrapper = shallow(<PaymentStatus {...props} />, {
      context: loadingContextValue,
      disableLifecycleMethods: true,
    });

    await wrapper.instance().loadGateways();

    expect(props.setUserData).toHaveBeenCalledWith(
      expect.objectContaining({
        payment_id: "payment-id",
        order_id: "order-id",
        remaining_payment_attempts: 1,
      }),
    );
  });

  it("updates a payment warning when gateway details have not changed", async () => {
    const payment = {
      payment_id: "payment-id",
      order_id: "order-id",
      payment_gateway: null,
      payment_requires_internet: null,
      payment_url: "https://payments.example/select",
      remaining_payment_attempts: 1,
    };
    props = createTestProps({
      userData: {...responseData, ...payment},
      params: {status: "gateway"},
    });
    getGateways.mockResolvedValue({
      ...payment,
      payment_warning: "global_deactivation",
      gateways: [{key: "offline", label: "Pay at a retailer"}],
    });
    wrapper = shallow(<PaymentStatus {...props} />, {
      context: loadingContextValue,
      disableLifecycleMethods: true,
    });

    await wrapper.instance().loadGateways();

    expect(props.setUserData).toHaveBeenCalledWith(
      expect.objectContaining({payment_warning: "global_deactivation"}),
    );
  });

  it("merges the latest user data after selecting a gateway", async () => {
    props = createTestProps({
      userData: {
        ...responseData,
        order_id: "order-1",
        payment_id: "payment-1",
      },
      params: {status: "gateway"},
    });
    selectGateway.mockResolvedValue({
      payment_id: "payment-1",
      payment_gateway: "online",
      payment_url: "https://payments.example/current",
    });
    wrapper = shallow(<PaymentStatus {...props} />, {
      context: loadingContextValue,
      disableLifecycleMethods: true,
    });
    wrapper.setState({selectedGateway: "online"});
    wrapper.setProps({
      userData: {...props.userData, first_name: "Updated"},
    });

    await wrapper.instance().proceedWithGateway();

    expect(props.setUserData).toHaveBeenCalledWith(
      expect.objectContaining({
        first_name: "Updated",
        payment_gateway: "online",
        payment_url: "https://payments.example/current",
      }),
    );
    wrapper.unmount();
  });

  it("ignores a gateway response that arrives after cancellation", async () => {
    let resolveSelection;
    const payment = {
      payment_id: "payment-id",
      payment_gateway: null,
      payment_requires_internet: null,
      payment_url: "https://payments.example/select",
    };
    getGateways.mockResolvedValue({
      gateways: [{key: "online", label: "Card"}],
    });
    selectGateway.mockReturnValue(
      new Promise((resolve) => {
        resolveSelection = resolve;
      }),
    );
    cancelUpgradePlan.mockResolvedValue({});
    props = createTestProps({
      userData: {
        ...responseData,
        ...payment,
        method: "mobile_phone",
        is_verified: true,
        in_upgrade: true,
      },
      params: {status: "gateway"},
    });
    validateToken.mockReturnValue(true);
    wrapper = shallow(<PaymentStatus {...props} />, {
      context: loadingContextValue,
    });
    await tick();
    wrapper.find(PaymentGateway).prop("onSelect")("online");
    const selection = wrapper.find(PaymentGateway).prop("onProceed")();
    await wrapper.find(PaymentGateway).prop("onCancel")();
    resolveSelection({
      ...payment,
      payment_gateway: "online",
      payment_requires_internet: true,
      payment_url: "https://payments.example/process",
    });
    await selection;
    expect(props.setUserData).toHaveBeenLastCalledWith(
      expect.objectContaining({
        in_upgrade: false,
        payment_url: null,
      }),
    );
    expect(props.navigate).toHaveBeenLastCalledWith("/default/status");
    expect(props.navigate).not.toHaveBeenCalledWith("/default/payment/draft");
  });

  it("allows retrying gateway selection after cancellation fails", async () => {
    let resolveSelection;
    let rejectCancellation;
    const payment = {
      payment_id: "payment-id",
      payment_gateway: null,
      payment_requires_internet: null,
      payment_url: "https://payments.example/select",
    };
    getGateways.mockResolvedValue({
      gateways: [{key: "online", label: "Card"}],
    });
    selectGateway.mockReturnValueOnce(
      new Promise((resolve) => {
        resolveSelection = resolve;
      }),
    );
    cancelUpgradePlan.mockReturnValue(
      new Promise((resolve, reject) => {
        rejectCancellation = reject;
      }),
    );
    props = createTestProps({
      userData: {
        ...responseData,
        ...payment,
        method: "mobile_phone",
        is_verified: true,
        in_upgrade: true,
      },
      params: {status: "gateway"},
    });
    validateToken.mockReturnValue(true);
    wrapper = shallow(<PaymentStatus {...props} />, {
      context: loadingContextValue,
    });
    await tick();
    wrapper.find(PaymentGateway).prop("onSelect")("online");
    const selection = wrapper.find(PaymentGateway).prop("onProceed")();
    const cancellation = wrapper.find(PaymentGateway).prop("onCancel")();
    expect(wrapper.find(PaymentGateway).prop("submitting")).toBe(true);
    rejectCancellation(new Error("Cancellation failed"));
    await cancellation;
    expect(wrapper.find(PaymentGateway).prop("submitting")).toBe(false);
    expect(props.navigate).not.toHaveBeenCalled();
    resolveSelection({...payment, payment_gateway: "online"});
    await selection;
    expect(props.setUserData).not.toHaveBeenCalled();
    expect(props.navigate).not.toHaveBeenCalled();
    selectGateway.mockResolvedValue({...payment, payment_gateway: "online"});
    await wrapper.find(PaymentGateway).prop("onProceed")();
    expect(selectGateway).toHaveBeenCalledTimes(2);
    expect(props.setUserData).toHaveBeenCalledTimes(1);
  });

  it("ignores a gateway response after unmounting", async () => {
    let resolveSelection;
    const payment = {
      payment_id: "payment-id",
      payment_gateway: null,
      payment_requires_internet: null,
      payment_url: "https://payments.example/select",
    };
    getGateways.mockResolvedValue({
      gateways: [{key: "online", label: "Card"}],
    });
    selectGateway.mockReturnValue(
      new Promise((resolve) => {
        resolveSelection = resolve;
      }),
    );
    props = createTestProps({
      userData: {...responseData, ...payment},
      params: {status: "gateway"},
    });
    validateToken.mockReturnValue(true);
    wrapper = shallow(<PaymentStatus {...props} />, {
      context: loadingContextValue,
    });
    await tick();
    wrapper.find(PaymentGateway).prop("onSelect")("online");
    const selection = wrapper.find(PaymentGateway).prop("onProceed")();
    wrapper.unmount();
    resolveSelection({
      ...payment,
      payment_gateway: "online",
      payment_requires_internet: true,
      payment_url: "https://payments.example/process",
    });
    await selection;
    expect(props.setUserData).not.toHaveBeenCalled();
    expect(props.navigate).not.toHaveBeenCalled();
  });

  it("discards a delayed gateway selection after leaving and returning", async () => {
    let resolveSelection;
    const purchase = {
      ...responseData,
      is_verified: true,
      in_upgrade: true,
      order_id: "order-1",
      payment_id: "payment-1",
      payment_gateway: null,
      payment_requires_internet: null,
      payment_url: "https://payments.example/select",
    };
    const settings = {subscriptions: true, payment_requires_internet: true};
    const store = createPaymentStatusStore(purchase, settings);
    getGateways.mockResolvedValue({
      gateways: [{key: "online", label: "Card"}],
    });
    selectGateway.mockReturnValue(
      new Promise((resolve) => {
        resolveSelection = resolve;
      }),
    );
    validateToken.mockReturnValue(true);

    wrapper = mountConnectedPaymentStatus(
      store,
      new Cookies(),
      "/default/payment/gateway",
    );
    await act(async () => {
      await tick();
      await tick();
    });
    wrapper.update();
    wrapper.find(PaymentGateway).prop("onSelect")("online");
    let selection;
    await act(async () => {
      selection = wrapper.find(PaymentGateway).prop("onProceed")();
      await tick();
    });
    const navigate = wrapper.find(PaymentStatus).prop("navigate");

    await act(async () => {
      navigate("/default/payment/draft");
      await tick();
      await tick();
    });
    const userDataAfterLeaving =
      store.getState().organization.configuration.userData;
    await act(async () => {
      resolveSelection({
        payment_id: "payment-1",
        payment_gateway: "online",
        payment_requires_internet: true,
        payment_url: "https://payments.example/online",
      });
      await selection;
    });
    wrapper.update();

    expect(store.getState().organization.configuration.userData).toEqual(
      userDataAfterLeaving,
    );
    expect(wrapper.find("Router").prop("location").pathname).toBe(
      "/default/payment/draft",
    );

    await act(async () => {
      navigate("/default/payment/gateway");
      await tick();
      await tick();
    });
    wrapper.update();
    expect(getGateways).toHaveBeenCalledTimes(2);
    expect(wrapper.find(PaymentGateway)).toHaveLength(1);
    expect(wrapper.find(PaymentGateway).prop("selected")).toBe(null);
    wrapper.unmount();
  });

  it("suppresses a delayed gateway selection error after leaving", async () => {
    let rejectSelection;
    const purchase = {
      ...responseData,
      is_verified: true,
      in_upgrade: true,
      order_id: "order-1",
      payment_id: "payment-1",
      payment_gateway: null,
      payment_requires_internet: null,
      payment_url: "https://payments.example/select",
    };
    const settings = {subscriptions: true, payment_requires_internet: true};
    const store = createPaymentStatusStore(purchase, settings);
    getGateways.mockResolvedValue({
      gateways: [{key: "online", label: "Card"}],
    });
    selectGateway.mockReturnValue(
      new Promise((_resolve, reject) => {
        rejectSelection = reject;
      }),
    );
    validateToken.mockReturnValue(true);
    const providerToast = jest.spyOn(toast, "error").mockImplementation();

    wrapper = mountConnectedPaymentStatus(
      store,
      new Cookies(),
      "/default/payment/gateway",
    );
    await act(async () => {
      await tick();
      await tick();
    });
    wrapper.update();
    wrapper.find(PaymentGateway).prop("onSelect")("online");
    let selection;
    await act(async () => {
      selection = wrapper.find(PaymentGateway).prop("onProceed")();
      await tick();
    });
    const navigate = wrapper.find(PaymentStatus).prop("navigate");
    await act(async () => {
      navigate("/default/payment/draft");
      await tick();
      await tick();
    });
    const userDataAfterLeaving =
      store.getState().organization.configuration.userData;

    await act(async () => {
      rejectSelection({
        response: {
          data: {code: "payment_blocked", detail: "Payment is blocked."},
        },
      });
      await selection;
    });
    wrapper.update();

    expect(providerToast).not.toHaveBeenCalled();
    expect(logError).not.toHaveBeenCalledWith(
      expect.anything(),
      "Unable to select payment gateway",
    );
    expect(store.getState().organization.configuration.userData).toEqual(
      userDataAfterLeaving,
    );
    expect(wrapper.find("Router").prop("location").pathname).toBe(
      "/default/payment/draft",
    );
    await act(async () => {
      navigate("/default/payment/gateway");
      await tick();
      await tick();
    });
    wrapper.update();
    expect(getGateways).toHaveBeenCalledTimes(2);
    expect(wrapper.find(PaymentGateway).prop("error")).toBe(false);
    wrapper.unmount();
  });

  it("does not prepare payment status after unmounting during token validation", async () => {
    let resolveValidation;
    props = createTestProps({
      userData: {...responseData, is_verified: true},
      params: {status: "success"},
    });
    validateToken.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveValidation = resolve;
        }),
    );
    props = withSuccessOutcome(props);
    wrapper = shallow(<PaymentStatus {...props} />, {
      context: loadingContextValue,
      disableLifecycleMethods: true,
    });
    const prepareStatus = jest.spyOn(wrapper.instance(), "prepareStatus");
    const mounting = wrapper.instance().componentDidMount();
    wrapper.unmount();
    resolveValidation(true);
    await mounting;
    expect(prepareStatus).not.toHaveBeenCalled();
    expect(props.setUserData).not.toHaveBeenCalled();
  });

  it("re-enables gateway selection when the response still requires it", async () => {
    const payment = {
      payment_id: "payment-id",
      payment_gateway: null,
      payment_requires_internet: null,
      payment_url: "https://payments.example/select",
    };
    getGateways.mockResolvedValue({
      ...payment,
      gateways: [{key: "offline", label: "Pay at a retailer"}],
    });
    selectGateway.mockResolvedValue(payment);
    props = createTestProps({
      userData: {...responseData, ...payment},
      params: {status: "gateway"},
    });
    validateToken.mockReturnValue(true);
    wrapper = shallow(<PaymentStatus {...props} />, {
      context: loadingContextValue,
    });
    await tick();
    wrapper.find(PaymentGateway).prop("onSelect")("offline");
    await wrapper.find(PaymentGateway).prop("onProceed")();
    const selector = wrapper.find(PaymentGateway);
    expect(selector.prop("submitting")).toBe(false);
    expect(selector.prop("error")).toBe(false);
    await selector.prop("onProceed")();
    expect(selectGateway).toHaveBeenCalledTimes(2);
  });

  it("prepares the draft page after a gateway is selected", async () => {
    const payment = {
      payment_id: "payment-id",
      payment_gateway: null,
      payment_requires_internet: null,
      payment_url: "https://payments.example/select",
    };
    getGateways.mockResolvedValue({
      ...payment,
      gateways: [{key: "online", label: "Card"}],
    });
    props = createTestProps({
      userData: {...responseData, ...payment},
      params: {status: "gateway"},
    });
    validateToken.mockReturnValue(true);
    wrapper = shallow(<PaymentStatus {...props} />, {
      context: loadingContextValue,
    });
    await tick();
    const selectedUserData = {
      ...responseData,
      ...payment,
      payment_gateway: "online",
      payment_requires_internet: true,
      payment_url: "https://payments.example/online",
    };
    wrapper.setProps({params: {status: "draft"}, userData: selectedUserData});
    await tick();
    expect(props.setUserData).toHaveBeenCalledTimes(1);
    expect(props.setUserData).toHaveBeenCalledWith({
      ...selectedUserData,
      mustLogin: true,
    });
    expect(validateToken).toHaveBeenCalledTimes(1);
    expect(getGateways).toHaveBeenCalledTimes(1);
    expect(selectGateway).not.toHaveBeenCalled();
  });

  it("skips gateway selection when the payment is already selected", async () => {
    props = createTestProps({
      userData: {
        ...responseData,
        payment_id: "payment-id",
        payment_gateway: "offline",
        payment_requires_internet: false,
        payment_url: "https://payments.example/process",
      },
      params: {status: "gateway"},
    });
    validateToken.mockReturnValue(true);
    wrapper = shallow(<PaymentStatus {...props} />, {
      context: loadingContextValue,
    });
    await tick();
    expect(getGateways).not.toHaveBeenCalled();
    expect(wrapper.find(PaymentGateway)).toHaveLength(0);
    expect(wrapper.find("Navigate").prop("to")).toBe(
      "/default/payment/process",
    );
  });

  it("lets an upgrading user abandon the upgrade from gateway selection", async () => {
    const payment = {
      payment_id: "payment-id",
      payment_gateway: null,
      payment_requires_internet: null,
    };
    getGateways.mockResolvedValue({
      gateways: [{key: "offline", label: "Pay at a retailer"}],
    });
    cancelUpgradePlan.mockResolvedValue({});
    props = createTestProps({
      userData: {
        ...responseData,
        ...payment,
        method: "mobile_phone",
        is_verified: true,
        in_upgrade: true,
      },
      params: {status: "gateway"},
    });
    validateToken.mockReturnValue(true);
    wrapper = shallow(<PaymentStatus {...props} />, {
      context: loadingContextValue,
    });
    await tick();
    const selector = wrapper.find(PaymentGateway);
    expect(selector.prop("cancelLabel")).toEqual("Cancel");
    await selector.prop("onCancel")();
    expect(cancelUpgradePlan).toHaveBeenCalledWith(
      props.orgSlug,
      props.userData.auth_token || props.userData.key,
      props.language,
    );
    expect(props.setUserData).toHaveBeenLastCalledWith(
      expect.objectContaining({
        in_upgrade: false,
        proceedToPayment: false,
        payment_url: null,
        payment_return_url: null,
        mustLogin: undefined,
        mustLogout: undefined,
        captivePortalLogoutOnly: undefined,
      }),
    );
    expect(props.navigate).toHaveBeenCalledWith(`/${props.orgSlug}/status`);
    expect(props.logout).not.toHaveBeenCalled();
  });

  it.each([false, true])(
    "preserves the portal session on an offline gateway return with sync auth %s",
    async (captivePortalSyncAuth) => {
      cancelUpgradePlan.mockResolvedValue({});
      props = createTestProps({
        captivePortalSyncAuth,
        userData: {
          ...responseData,
          is_verified: true,
          in_upgrade: true,
          payment_id: "payment-id",
          payment_gateway: "offline",
          payment_requires_internet: false,
        },
        params: {status: "cancelled"},
        isAuthenticated: true,
      });
      props.cookies.set("default_mustLogin", true, {path: "/"});
      localStorage.setItem("default_mustLogin", "true");
      validateToken.mockResolvedValue(true);
      props = withLegacyOutcome(props, "cancelled");
      wrapper = shallow(<PaymentStatus {...props} />, {
        context: loadingContextValue,
      });
      await tick();
      expect(props.setUserData).toHaveBeenLastCalledWith(
        expect.objectContaining({
          in_upgrade: false,
          mustLogin: undefined,
          mustLogout: undefined,
          captivePortalLogoutOnly: undefined,
        }),
      );
      expect(props.logout).not.toHaveBeenCalled();
      expect(props.navigate).toHaveBeenCalledWith("/default/status");
      expect(props.cookies.get("default_mustLogin")).toBeUndefined();
      expect(localStorage.getItem("default_mustLogin")).toBeNull();
    },
  );

  it.each([
    ["absent", false, {}, undefined],
    ["absent", true, {}, true],
    ["undefined", false, {payment_requires_internet: undefined}, undefined],
    ["undefined", true, {payment_requires_internet: undefined}, true],
  ])(
    "uses the organization setting when payment requirement is %s and the setting is %s",
    async (description, internetRequired, payment, expectedLogout) => {
      cancelUpgradePlan.mockResolvedValue({});
      props = createTestProps({
        settings: {payment_requires_internet: internetRequired},
        userData: {...responseData, in_upgrade: true, ...payment},
        params: {status: "failed"},
      });
      wrapper = shallow(<PaymentStatus {...props} />, {
        context: loadingContextValue,
        disableLifecycleMethods: true,
      });
      await wrapper.instance().backToStatus();
      expect(props.setUserData).toHaveBeenCalledWith(
        expect.objectContaining({
          mustLogout: expectedLogout,
          captivePortalLogoutOnly: expectedLogout,
        }),
      );
    },
  );

  it("preserves the portal session when an offline upgrade is already cancelled", async () => {
    cancelUpgradePlan.mockRejectedValue({response: {status: 404}});
    validateToken.mockImplementation(
      async (_cookies, _orgSlug, setValidatedUserData, userData) => {
        setValidatedUserData({...userData, in_upgrade: false});
        return true;
      },
    );
    props = createTestProps({
      userData: {
        ...responseData,
        in_upgrade: true,
        payment_requires_internet: false,
      },
      params: {status: "failed"},
    });
    wrapper = shallow(<PaymentStatus {...props} />, {
      context: loadingContextValue,
      disableLifecycleMethods: true,
    });
    await wrapper.instance().backToStatus();
    expect(props.setUserData).toHaveBeenCalledWith(
      expect.objectContaining({
        in_upgrade: false,
        mustLogout: undefined,
        captivePortalLogoutOnly: undefined,
      }),
    );
    expect(props.logout).not.toHaveBeenCalled();
  });

  it("lets a new user give up from gateway selection", async () => {
    const payment = {
      payment_id: "payment-id",
      payment_gateway: null,
      payment_requires_internet: null,
    };
    getGateways.mockResolvedValue({
      gateways: [{key: "offline", label: "Pay at a retailer"}],
    });
    props = createTestProps({
      userData: {...responseData, ...payment, is_verified: false},
      params: {status: "gateway"},
    });
    validateToken.mockReturnValue(true);
    wrapper = shallow(<PaymentStatus {...props} />, {
      context: loadingContextValue,
    });
    await tick();
    const selector = wrapper.find(PaymentGateway);
    expect(selector.prop("cancelLabel")).toEqual(
      "Cancel operation and log out",
    );
    selector.prop("onCancel")();
    expect(cancelUpgradePlan).not.toHaveBeenCalled();
    expect(props.setUserData).toHaveBeenCalledWith(
      expect.objectContaining({mustLogout: true}),
    );
    expect(props.navigate).toHaveBeenCalledWith(`/${props.orgSlug}/status`);
  });

  it("uses the saved gateway returned by the authoritative gateway lookup", async () => {
    const purchase = {
      ...responseData,
      is_verified: true,
      in_upgrade: true,
      order_id: "order-1",
      payment_id: "payment-1",
      payment_gateway: null,
      payment_requires_internet: null,
      payment_url: "https://payments.example/select",
    };
    const settings = {subscriptions: true, payment_requires_internet: true};
    const store = createPaymentStatusStore(purchase, settings);
    getGateways.mockResolvedValue({
      payment_id: "payment-1",
      payment_gateway: "offline",
      payment_requires_internet: false,
      payment_url: "https://payments.example/offline",
      gateways: [{key: "offline", label: "Pay at a retailer"}],
    });
    validateToken.mockReturnValue(true);

    wrapper = mountConnectedPaymentStatus(
      store,
      new Cookies(),
      "/default/payment/gateway",
    );
    await act(async () => {
      await tick();
      await tick();
    });
    wrapper.update();

    expect(store.getState().organization.configuration.userData).toEqual(
      expect.objectContaining({
        payment_gateway: "offline",
        payment_requires_internet: false,
        payment_url: "https://payments.example/offline",
      }),
    );
    expect(wrapper.find("Router").prop("location").pathname).toBe(
      "/default/payment/process",
    );
    expect(selectGateway).not.toHaveBeenCalled();
    wrapper.unmount();
  });

  it("shows a retry action when loading gateways fails", async () => {
    props = createTestProps({
      userData: {
        ...responseData,
        payment_id: "payment-id",
        payment_gateway: null,
        payment_requires_internet: null,
        payment_url: "https://payments.example/select",
      },
      params: {status: "gateway"},
    });
    getGateways.mockRejectedValue(new Error("Network error"));
    validateToken.mockReturnValue(true);
    wrapper = shallow(<PaymentStatus {...props} />, {
      context: loadingContextValue,
    });
    await tick();
    const selector = wrapper.find(PaymentGateway);
    expect(selector.prop("error")).toBe(true);
    expect(props.authenticate).not.toHaveBeenCalled();
    getGateways.mockResolvedValue({gateways: []});
    await selector.prop("onRetry")();
    expect(getGateways).toHaveBeenCalledTimes(2);
    expect(wrapper.find(PaymentGateway).prop("error")).toBe(false);
  });

  it("redirects unauthenticated users away from gateway selection", async () => {
    props = createTestProps({
      userData: {},
      params: {status: "gateway"},
      isAuthenticated: false,
    });
    validateToken.mockReturnValue(false);
    wrapper = shallow(<PaymentStatus {...props} />, {
      context: loadingContextValue,
    });
    expect(wrapper.find(Loader)).toHaveLength(0);
    expect(wrapper.find("Navigate").prop("to")).toBe("/default/status");
    await tick();
    expect(getGateways).not.toHaveBeenCalled();
    expect(wrapper.find(PaymentGateway)).toHaveLength(0);
  });

  it.each([
    ["no pending payment", {}],
    [
      "not bank_card",
      {
        payment_id: "payment-id",
        payment_requires_internet: null,
        method: "mobile_phone",
      },
    ],
    [
      "verified and not upgrading",
      {
        payment_id: "payment-id",
        payment_requires_internet: null,
        is_verified: true,
      },
    ],
  ])("redirects to status from gateway selection: %s", async (_, overrides) => {
    props = createTestProps({
      userData: {...responseData, ...overrides},
      params: {status: "gateway"},
      isAuthenticated: true,
    });
    validateToken.mockReturnValue(true);
    wrapper = shallow(<PaymentStatus {...props} />, {
      context: loadingContextValue,
    });
    await tick();
    expect(wrapper.find("Navigate").prop("to")).toBe("/default/status");
    expect(getGateways).not.toHaveBeenCalled();
  });

  it("offers a status recheck on a cold failed return without context", () => {
    props = createTestProps({
      userData: {key: responseData.key},
      params: {status: "failed"},
      isAuthenticated: true,
    });
    validateToken.mockReturnValue(true);
    wrapper = shallow(<PaymentStatus {...props} />, {
      context: loadingContextValue,
    });
    expect(wrapper.text()).toContain(
      "Your payment status is not available yet. Please check again.",
    );
    expect(wrapper.find("Navigate").length).toEqual(0);
    expect(wrapper.find(".payment-status-row-1").length).toEqual(0);
  });

  it("should show a loader instead of the wrong abandon button on a cold draft load", () => {
    // Cold reload: in_upgrade unknown until validateToken resolves, so
    // isDraftUpgrade cannot be decided yet. Rendering renderDraft early would
    // briefly wire the abandon button to logout instead of backToStatus.
    props = createTestProps({
      userData: {},
      params: {status: "draft"},
    });
    validateToken.mockReturnValue(true);
    wrapper = shallow(<PaymentStatus {...props} />, {
      context: loadingContextValue,
    });
    expect(wrapper.find(Loader)).toHaveLength(1);
    expect(wrapper.find("Navigate").length).toEqual(0);
    expect(wrapper.find(".main-column.single").length).toEqual(0);
    expect(wrapper.find("button.button.full").length).toEqual(0);
  });

  it("should call logout correctly when clicking on logout button", async () => {
    const spyToast = jest.spyOn(toast, "success");
    props = createTestProps({
      userData: responseData,
      params: {status: "failed"},
    });
    validateToken.mockReturnValue(true);
    props = withLegacyOutcome(props);
    wrapper = shallow(<PaymentStatus {...props} />, {
      context: loadingContextValue,
    });
    await tick();
    expect(wrapper.find(".payment-status-row-4 .button").length).toEqual(1);
    wrapper.find(".payment-status-row-4 .button").simulate("click", {});
    expect(wrapper.instance().props.setUserData).toHaveBeenCalledWith({
      ...props.userData,
      mustLogout: true,
      payment_url: null,
    });
    expect(wrapper.find("Navigate").length).toEqual(0);
    expect(spyToast.mock.calls.length).toBe(0);
    expect(props.navigate).toHaveBeenCalledWith(`/${props.orgSlug}/status`);
  });

  it("should redirect to status page if user is already verified", async () => {
    const spyToast = jest.spyOn(toast, "success");
    props = createTestProps({
      userData: {...responseData, is_verified: true},
      params: {status: "failed"},
    });
    validateToken.mockReturnValue(true);
    props = withLegacyOutcome(props);
    wrapper = shallow(<PaymentStatus {...props} />, {
      context: loadingContextValue,
    });
    await tick();
    expect(wrapper.find("Navigate").length).toEqual(1);
    expect(wrapper.find("Navigate").props().to).toEqual("/default/status");
    expect(spyToast.mock.calls.length).toBe(0);
  });

  it("should cancel an upgrade when payment is cancelled", async () => {
    props = createTestProps({
      userData: {...responseData, in_upgrade: true},
      params: {status: "cancelled"},
    });
    cancelUpgradePlan.mockResolvedValue({in_upgrade: false, payment_url: null});
    validateToken.mockReturnValue(true);
    props = withLegacyOutcome(props, "cancelled");
    wrapper = shallow(<PaymentStatus {...props} />, {
      context: loadingContextValue,
    });
    await tick();
    expect(cancelUpgradePlan).toHaveBeenCalledWith(
      props.orgSlug,
      responseData.key,
      undefined,
    );
    expect(props.navigate).toHaveBeenCalledWith(`/${props.orgSlug}/status`);
  });

  it.each([
    ["token validation fails", true, false],
    ["the user is unauthenticated", false, false],
  ])(
    "redirects a cancelled payment when %s",
    async (_, isAuthenticated, valid) => {
      props = createTestProps({
        userData: {},
        params: {status: "cancelled"},
        isAuthenticated,
      });
      validateToken.mockResolvedValue(valid);
      props = withLegacyOutcome(props);
      wrapper = shallow(<PaymentStatus {...props} />, {
        context: loadingContextValue,
      });
      await tick();
      expect(wrapper.find("Navigate").prop("to")).toBe("/default/status");
      expect(cancelUpgradePlan).not.toHaveBeenCalled();
    },
  );

  it("keeps the cancellation loader while a valid cancellation is pending", async () => {
    let resolveCancellation;
    props = createTestProps({
      userData: {...responseData, in_upgrade: true},
      params: {status: "cancelled"},
      isAuthenticated: true,
    });
    validateToken.mockResolvedValue(true);
    cancelUpgradePlan.mockReturnValue(
      new Promise((resolve) => {
        resolveCancellation = resolve;
      }),
    );
    props = withLegacyOutcome(props, "cancelled");
    wrapper = shallow(<PaymentStatus {...props} />, {
      context: loadingContextValue,
    });
    await tick();
    expect(wrapper.find(Loader)).toHaveLength(1);
    expect(props.navigate).not.toHaveBeenCalled();
    resolveCancellation({});
    await tick();
  });

  it("should clear a cancelled payment before returning to status", async () => {
    props = createTestProps({
      userData: {
        ...responseData,
        payment_id: "payment-id",
        payment_gateway: "offline",
      },
      params: {status: "cancelled"},
    });
    validateToken.mockReturnValue(true);
    props = withLegacyOutcome(props, "cancelled");
    wrapper = shallow(<PaymentStatus {...props} />, {
      context: loadingContextValue,
    });
    await tick();
    expect(props.setUserData).toHaveBeenCalledWith({
      ...props.userData,
      payment_id: null,
      payment_gateway: null,
      payment_url: null,
      payment_return_url: null,
      proceedToPayment: false,
    });
    expect(props.navigate).toHaveBeenCalledWith(`/${props.orgSlug}/status`);
  });

  it("redirect to status + cp logout on success when payment requires internet", async () => {
    const spyToast = jest.spyOn(toast, "success");
    props = createTestProps({
      userData: {...responseData, is_verified: true},
      params: {status: "success"},
    });
    validateToken.mockReturnValue(true);
    props = withSuccessOutcome(props);
    wrapper = shallow(<PaymentStatus {...props} />, {
      context: loadingContextValue,
      disableLifecycleMethods: true,
    });
    const comp = wrapper.instance();
    comp.componentDidMount();
    await tick();
    expect(wrapper.find("Navigate").length).toEqual(1);
    expect(wrapper.find("Navigate").props().to).toEqual("/default/status");
    expect(spyToast.mock.calls.length).toBe(1);
    expect(comp.props.logout).not.toHaveBeenCalled();
    expect(comp.props.setUserData.mock.calls.pop()).toEqual([
      {
        ...props.userData,
        mustLogin: false,
        mustLogout: true,
        repeatLogin: true,
      },
    ]);
  });

  it.each([
    [true, {mustLogin: "false", mustLogout: "true", repeatLogin: "true"}],
    [false, {mustLogin: "true", mustLogout: "false", repeatLogin: "false"}],
  ])(
    "persists the captive portal flags on success with sync auth (payment_requires_internet: %s)",
    async (paymentRequiresInternet, expected) => {
      props = createTestProps({
        userData: {...responseData, is_verified: true},
        params: {status: "success"},
        captivePortalSyncAuth: true,
        cookies: new Cookies(),
      });
      props.settings.payment_requires_internet = paymentRequiresInternet;
      validateToken.mockReturnValue(true);
      props = withSuccessOutcome(props);
      wrapper = shallow(<PaymentStatus {...props} />, {
        context: loadingContextValue,
        disableLifecycleMethods: true,
      });
      wrapper.instance().componentDidMount();
      await tick();
      Object.entries(expected).forEach(([flag, value]) => {
        expect(String(props.cookies.get(`default_${flag}`))).toBe(value);
        expect(localStorage.getItem(`default_${flag}`)).toBe(value);
        props.cookies.remove(`default_${flag}`, {path: "/"});
        localStorage.removeItem(`default_${flag}`);
      });
    },
  );

  it("redirect to status + cp login on success when payment does not require internet", async () => {
    const spyToast = jest.spyOn(toast, "success");
    props = createTestProps({
      userData: {...responseData, is_verified: true},
      params: {status: "success"},
    });
    props.settings.payment_requires_internet = false;
    validateToken.mockReturnValue(true);
    props = withSuccessOutcome(props);
    wrapper = shallow(<PaymentStatus {...props} />, {
      context: loadingContextValue,
      disableLifecycleMethods: true,
    });
    const comp = wrapper.instance();
    comp.componentDidMount();
    await tick();
    expect(wrapper.find("Navigate").length).toEqual(1);
    expect(wrapper.find("Navigate").props().to).toEqual("/default/status");
    expect(spyToast.mock.calls.length).toBe(1);
    expect(comp.props.logout).not.toHaveBeenCalled();
    expect(comp.props.setUserData.mock.calls.pop()).toEqual([
      {
        ...props.userData,
        mustLogin: true,
        mustLogout: false,
        repeatLogin: false,
      },
    ]);
  });

  it("restarts the portal session after success when captive portal supports CoA", async () => {
    const spyToast = jest.spyOn(toast, "success");
    props = createTestProps({
      userData: {...responseData, is_verified: true},
      params: {status: "success"},
    });
    props.settings.captive_portal_supports_coa = true;
    validateToken.mockReturnValue(true);
    props = withSuccessOutcome(props);
    wrapper = shallow(<PaymentStatus {...props} />, {
      context: loadingContextValue,
      disableLifecycleMethods: true,
    });
    const comp = wrapper.instance();
    comp.componentDidMount();
    await tick();
    expect(wrapper.find("Navigate").length).toEqual(1);
    expect(wrapper.find("Navigate").props().to).toEqual("/default/status");
    expect(spyToast.mock.calls.length).toBe(1);
    expect(comp.props.logout).not.toHaveBeenCalled();
    expect(comp.props.setUserData).toHaveBeenCalledWith(
      expect.objectContaining({
        mustLogin: false,
        mustLogout: true,
        repeatLogin: true,
      }),
    );
  });

  it("preserves the existing portal session after a paid offline upgrade", async () => {
    const customer = {
      ...responseData,
      is_verified: true,
      method: "mobile_phone",
      in_upgrade: true,
      payment_id: "payment-1",
      payment_requires_internet: false,
      payment_outcome: {status: "success", payment_id: "payment-1"},
    };
    props = createTestProps({
      userData: customer,
      params: {status: "success"},
      settings: {
        ...defaultConfig.settings,
        payment_requires_internet: false,
        captive_portal_supports_coa: true,
      },
    });
    storePaymentReturnContext(
      customer,
      props.settings,
      props.orgSlug,
      "aa:bb:cc:dd:ee:ff",
    );
    props.userData = {...customer, payment_requires_internet: true};
    validateToken.mockResolvedValue(true);
    wrapper = shallow(<PaymentStatus {...props} />, {
      context: loadingContextValue,
      disableLifecycleMethods: true,
    });

    await wrapper.instance().componentDidMount();

    expect(props.setUserData).not.toHaveBeenCalledWith(
      expect.objectContaining({mustLogout: true}),
    );
    expect(
      sessionStorage.getItem(paymentReconnectMacKey(props.orgSlug)),
    ).toBeNull();
    expect(takePaymentReturnContext(props.orgSlug)).toBeNull();
  });

  it.each([
    // Internet-required payment without CoA must log out then log in again.
    [
      "an internet-required payment without CoA",
      true,
      false,
      {mustLogin: false, mustLogout: true, repeatLogin: true},
    ],
    // An offline payment must establish a portal session after it succeeds.
    [
      "a payment that does not require Internet without CoA",
      false,
      false,
      {mustLogin: true, mustLogout: false, repeatLogin: false},
    ],
    // CoA does not guarantee that the old accounting session is closed.
    [
      "an internet-required payment with CoA",
      true,
      true,
      {mustLogin: false, mustLogout: true, repeatLogin: true},
    ],
    // Without a prior portal session, CoA cannot authorize the user.
    [
      "a payment that does not require Internet with CoA",
      false,
      true,
      {mustLogin: true, mustLogout: false, repeatLogin: false},
    ],
  ])(
    "sets payment success flags for %s",
    async (
      _,
      paymentRequiresInternet,
      captivePortalSupportsCoa,
      expectedFlags,
    ) => {
      props = createTestProps({
        userData: {...responseData, is_verified: true},
        params: {status: "success"},
      });
      props.settings.payment_requires_internet = paymentRequiresInternet;
      props.settings.captive_portal_supports_coa = captivePortalSupportsCoa;
      validateToken.mockReturnValue(true);
      props = withSuccessOutcome(props);
      wrapper = shallow(<PaymentStatus {...props} />, {
        context: loadingContextValue,
        disableLifecycleMethods: true,
      });
      await wrapper.instance().componentDidMount();
      expect(props.setUserData.mock.calls).toEqual(
        expectedFlags ? [[{...props.userData, ...expectedFlags}]] : [],
      );
    },
  );

  it("preserves portal access after an external offline upgrade with CoA", async () => {
    const cookies = new Cookies();
    props = createTestProps({
      userData: {},
      params: {status: "success"},
      captivePortalSyncAuth: true,
      cookies,
    });
    props.settings.payment_requires_internet = false;
    props.settings.captive_portal_supports_coa = true;
    storePaymentReturnContext(
      {
        ...responseData,
        in_upgrade: true,
        payment_requires_internet: false,
      },
      props.settings,
      props.orgSlug,
    );
    props = withSuccessOutcome(props);
    wrapper = shallow(<PaymentStatus {...props} />, {
      context: loadingContextValue,
      disableLifecycleMethods: true,
    });
    const validatedUser = {
      ...responseData,
      method: "mobile_phone",
      is_verified: true,
      in_upgrade: undefined,
    };
    validateToken.mockImplementation(async () => {
      wrapper.setProps({userData: validatedUser});
      return true;
    });
    await wrapper.instance().componentDidMount();
    expect(props.setUserData).not.toHaveBeenCalledWith(
      expect.objectContaining({mustLogout: true}),
    );
    ["mustLogin", "mustLogout", "repeatLogin"].forEach((flag) => {
      expect(cookies.get(`default_${flag}`)).toBeUndefined();
      expect(localStorage.getItem(`default_${flag}`)).toBeNull();
    });
  });

  it("does not submit a captive portal login after an offline iframe upgrade", async () => {
    const cookies = new Cookies();
    const settings = {
      ...defaultConfig.settings,
      payment_iframe: true,
      payment_requires_internet: false,
      captive_portal_supports_coa: true,
    };
    const validatedUser = {
      ...responseData,
      method: "mobile_phone",
      is_verified: true,
      in_upgrade: undefined,
      payment_id: "payment-1",
      payment_outcome: {status: "success", payment_id: "payment-1"},
    };
    const purchasingMac = "aa:bb:cc:dd:ee:ff";
    storePaymentReturnContext(
      {...validatedUser, in_upgrade: true, payment_requires_internet: false},
      settings,
      props.orgSlug,
      purchasingMac,
    );
    axios.mockResolvedValueOnce({
      status: 200,
      data: [
        {
          session_id: "purchasing-device",
          calling_station_id: purchasingMac,
        },
      ],
      headers: {},
    });
    let resolvePaymentValidation;
    validateToken
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolvePaymentValidation = resolve;
          }),
      )
      .mockResolvedValue(true);
    const submit = jest
      .spyOn(HTMLFormElement.prototype, "submit")
      .mockImplementation(() => {});
    const store = {
      subscribe: () => {},
      dispatch: () => {},
      getState: () => ({
        organization: {
          configuration: {
            ...defaultConfig,
            isAuthenticated: true,
            userData: validatedUser,
          },
        },
        language: "en",
      }),
    };
    const setUserData = jest.fn((data) => Object.assign(validatedUser, data));
    const paymentProps = createTestProps({
      cookies,
      params: {status: "success"},
      settings,
      userData: validatedUser,
      setUserData,
      isAuthenticated: true,
      captivePortalSyncAuth: true,
    });
    wrapper = mount(
      <Provider store={store}>
        <MemoryRouter
          initialEntries={["/default/payment/success"]}
          future={{v7_startTransition: true, v7_relativeSplatPath: true}}
        >
          <Routes>
            <Route
              path="/default/payment/success"
              element={<PaymentStatus {...paymentProps} />}
            />
            <Route path="/default/status" element={<div>Current access</div>} />
          </Routes>
        </MemoryRouter>
      </Provider>,
    );
    await tick();
    wrapper.update();
    expect(wrapper.find("Router").prop("location").pathname).toBe(
      "/default/payment/success",
    );
    await act(async () => {
      resolvePaymentValidation(true);
      await tick();
    });
    wrapper.update();
    expect(wrapper.find("Router").prop("location").pathname).toBe(
      "/default/status",
    );
    expect(submit).not.toHaveBeenCalled();
    expect(wrapper.text()).toContain("Current access");
    ["mustLogin", "mustLogout", "repeatLogin"].forEach((flag) => {
      cookies.remove(`default_${flag}`, {path: "/"});
      localStorage.removeItem(`default_${flag}`);
    });
    wrapper.unmount();
  });

  it.each([
    [
      "restarts the portal session with CoA",
      true,
      {mustLogin: false, mustLogout: true, repeatLogin: true},
    ],
    [
      "restarts the portal session without CoA",
      false,
      {mustLogin: false, mustLogout: true, repeatLogin: true},
    ],
  ])(
    "%s for an external online upgrade",
    async (_, captivePortalSupportsCoa, expectedFlags) => {
      props = createTestProps({
        userData: {},
        params: {status: "success"},
      });
      props.settings.payment_requires_internet = false;
      props.settings.captive_portal_supports_coa = captivePortalSupportsCoa;
      storePaymentReturnContext(
        {
          ...responseData,
          in_upgrade: true,
          payment_requires_internet: true,
        },
        props.settings,
        props.orgSlug,
      );
      props = withSuccessOutcome(props);
      wrapper = shallow(<PaymentStatus {...props} />, {
        context: loadingContextValue,
        disableLifecycleMethods: true,
      });
      const validatedUser = {
        ...responseData,
        method: "mobile_phone",
        is_verified: true,
        in_upgrade: undefined,
      };
      validateToken.mockImplementation(async () => {
        wrapper.setProps({userData: validatedUser});
        return true;
      });
      await wrapper.instance().componentDidMount();
      expect(props.setUserData.mock.calls).toEqual(
        expectedFlags ? [[{...validatedUser, ...expectedFlags}]] : [],
      );
    },
  );

  it("should set proceedToPayment in userData and not persist it without sync auth", async () => {
    // If the payment requires internet, proceedToPayment should
    // be set to true in userData
    validateToken.mockReturnValue(true);
    // Test payment_requires_internet is set to false
    let mockCookiesSet = jest.fn();
    props = createTestProps({
      userData: {...responseData, is_verified: false},
      params: {status: "draft"},
      cookies: {set: mockCookiesSet, get: jest.fn(), remove: jest.fn()},
    });
    props.settings.payment_requires_internet = false;
    wrapper = shallow(<PaymentStatus {...props} />, {
      context: loadingContextValue,
    });
    await tick();
    wrapper.instance().props.setUserData.mockClear();
    let payProcButton = wrapper
      .find("Link.button.full")
      .findWhere((node) => node.text() === t`PAY_PROC_BTN`)
      .first();
    payProcButton.simulate("click");
    expect(wrapper.instance().props.setUserData).not.toHaveBeenCalled();
    expect(mockCookiesSet).not.toHaveBeenCalled();
    // Test payment_requires_internet is set to true, without sync auth
    mockCookiesSet = jest.fn();
    props = createTestProps({
      userData: {...responseData, is_verified: false},
      params: {status: "draft"},
      cookies: {set: mockCookiesSet, get: jest.fn(), remove: jest.fn()},
    });
    props.settings.payment_requires_internet = true;
    wrapper = shallow(<PaymentStatus {...props} />, {
      context: loadingContextValue,
    });
    await tick();
    payProcButton = wrapper
      .find("Link.button.full")
      .findWhere((node) => node.text() === t`PAY_PROC_BTN`)
      .first();
    payProcButton.simulate("click");
    expect(wrapper.instance().props.setUserData).toHaveBeenCalledWith({
      ...responseData,
      is_verified: false,
      mustLogin: true,
      proceedToPayment: true,
    });
    // Async auth never reloads the page, so there is nothing to survive
    // and the flag doesn't need to be persisted outside Redux.
    expect(mockCookiesSet).not.toHaveBeenCalled();
  });

  it("should persist proceedToPayment cookie for sync auth", async () => {
    validateToken.mockReturnValue(true);
    const mockCookiesSet = jest.fn();
    const mockCookiesRemove = jest.fn();
    const mockCookiesGet = jest.fn();
    props = createTestProps({
      userData: {...responseData, is_verified: false},
      params: {status: "draft"},
      captivePortalSyncAuth: true,
      cookies: {
        set: mockCookiesSet,
        remove: mockCookiesRemove,
        get: mockCookiesGet,
      },
    });
    props.settings.payment_requires_internet = true;
    wrapper = shallow(<PaymentStatus {...props} />, {
      context: loadingContextValue,
    });
    await tick();
    const payProcButton = wrapper
      .find("Link.button.full")
      .findWhere((node) => node.text() === t`PAY_PROC_BTN`)
      .first();
    payProcButton.simulate("click");
    // Verify the cookie was set
    expect(mockCookiesSet).toHaveBeenCalledWith(
      "default_proceedToPayment",
      true,
      {path: "/", maxAge: 60},
    );
    // Verify userData was updated with proceedToPayment
    expect(wrapper.instance().props.setUserData).toHaveBeenCalledWith(
      expect.objectContaining({proceedToPayment: true}),
    );
  });

  it("uses the selected gateway requirement instead of the organization fallback", async () => {
    const mockCookiesSet = jest.fn();
    props = createTestProps({
      userData: {
        ...responseData,
        is_verified: false,
        payment_requires_internet: false,
      },
      params: {status: "draft"},
      captivePortalSyncAuth: true,
      cookies: {set: mockCookiesSet, get: jest.fn(), remove: jest.fn()},
    });
    validateToken.mockReturnValue(true);
    wrapper = shallow(<PaymentStatus {...props} />, {
      context: loadingContextValue,
    });
    await tick();
    const payProcButton = wrapper
      .find("Link.button.full")
      .findWhere((node) => node.text() === t`PAY_PROC_BTN`)
      .first();
    expect(payProcButton.prop("to")).toBe("/default/payment/process");
    props.setUserData.mockClear();
    payProcButton.simulate("click");
    expect(props.setUserData).not.toHaveBeenCalled();
    expect(mockCookiesSet).not.toHaveBeenCalled();
  });

  it("should redirect to status if success but unverified", async () => {
    const spyToast = jest.spyOn(toast, "success");
    props = createTestProps({
      userData: {...responseData, is_verified: false},
      params: {status: "success"},
    });
    validateToken.mockReturnValue(true);
    props = withSuccessOutcome(props);
    wrapper = shallow(<PaymentStatus {...props} />, {
      context: loadingContextValue,
    });
    await tick();
    expect(wrapper.find("Navigate").length).toEqual(1);
    expect(wrapper.find("Navigate").props().to).toEqual("/default/status");
    expect(spyToast.mock.calls.length).toBe(0);
  });

  it("should redirect to status if success but not using bank_card method", async () => {
    const spyToast = jest.spyOn(toast, "success");
    props = createTestProps({
      params: {status: "success"},
      settings: {
        subscriptions: true,
        mobile_phone_verification: true,
      },
      userData: {...responseData, method: "mobile_phone"},
    });
    validateToken.mockReturnValue(true);
    props = withSuccessOutcome(props);
    wrapper = shallow(<PaymentStatus {...props} />, {
      context: loadingContextValue,
    });
    await tick();
    expect(wrapper.find("Navigate").length).toEqual(1);
    expect(wrapper.find("Navigate").props().to).toEqual("/default/status");
    expect(spyToast.mock.calls.length).toBe(0);
  });

  it("should redirect to status if failed but not using bank_card method", async () => {
    const spyToast = jest.spyOn(toast, "success");
    props = createTestProps({
      params: {status: "failed"},
      settings: {
        subscriptions: true,
        mobile_phone_verification: true,
      },
      userData: {...responseData, method: "mobile_phone"},
    });
    validateToken.mockReturnValue(true);
    props = withLegacyOutcome(props);
    wrapper = shallow(<PaymentStatus {...props} />, {
      context: loadingContextValue,
    });
    await tick();
    expect(wrapper.find("Navigate").length).toEqual(1);
    expect(wrapper.find("Navigate").props().to).toEqual("/default/status");
    expect(spyToast.mock.calls.length).toBe(0);
  });

  it("should not force captive portal login when retrying and payment does not require internet", async () => {
    const mockCookiesSet = jest.fn();
    props = createTestProps({
      params: {status: "failed"},
      cookies: {set: mockCookiesSet, get: jest.fn(), remove: jest.fn()},
      settings: {
        subscriptions: true,
        mobile_phone_verification: true,
        payment_requires_internet: false,
      },
      userData: {
        ...responseData,
        method: "mobile_phone",
        is_verified: true,
        in_upgrade: true,
        payment_url: "https://payment.example.com/pay/1",
      },
    });
    validateToken.mockReturnValue(true);
    props = withLegacyOutcome(props);
    wrapper = shallow(<PaymentStatus {...props} />, {
      context: loadingContextValue,
    });
    await tick();
    expect(wrapper.find("Navigate").length).toEqual(0);
    expect(wrapper.find(".payment-status-row-1").length).toEqual(1);
    expect(
      wrapper.find(".payment-status-row-3 .button").at(0).props().to,
    ).toEqual("/default/payment/process");
    wrapper.find(".payment-status-row-3 .button").at(0).simulate("click");
    expect(mockCookiesSet).not.toHaveBeenCalled();
    expect(wrapper.instance().props.setUserData).not.toHaveBeenCalled();
    // No captive portal login needed when internet is not required, so the
    // retry is a plain navigation and paymentProceedHandler must not run.
    expect(props.authenticate).not.toHaveBeenCalled();
  });

  it("should retry a failed payment on the gateway page when no gateway is selected", async () => {
    props = createTestProps({
      params: {status: "failed"},
      userData: {
        ...responseData,
        payment_id: "payment-id",
        payment_url: "https://payment.example.com/pay/1",
        payment_requires_internet: null,
      },
    });
    validateToken.mockReturnValue(true);
    props = withLegacyOutcome(props);
    wrapper = shallow(<PaymentStatus {...props} />, {
      context: loadingContextValue,
    });
    await tick();
    expect(
      wrapper.find(".payment-status-row-3 .button").at(0).props().to,
    ).toEqual("/default/payment/gateway");
  });

  it("should retry a failed upgrade on the gateway page when no gateway is selected", async () => {
    props = createTestProps({
      params: {status: "failed"},
      userData: {
        ...responseData,
        method: "mobile_phone",
        is_verified: true,
        in_upgrade: true,
        payment_id: "payment-id",
        payment_url: "https://payment.example.com/pay/1",
        payment_requires_internet: null,
      },
    });
    validateToken.mockReturnValue(true);
    props = withLegacyOutcome(props);
    wrapper = shallow(<PaymentStatus {...props} />, {
      context: loadingContextValue,
    });
    await tick();
    const retryButton = wrapper.find(".payment-status-row-3 .button").at(0);
    expect(retryButton.props().to).toEqual("/default/payment/gateway");
    retryButton.simulate("click");
    expect(props.authenticate).not.toHaveBeenCalled();
  });

  it("should log into the captive portal when retrying a failed upgrade", async () => {
    const mockCookiesSet = jest.fn();
    props = createTestProps({
      params: {status: "failed"},
      captivePortalSyncAuth: true,
      cookies: {set: mockCookiesSet, get: jest.fn(), remove: jest.fn()},
      settings: {
        subscriptions: true,
        mobile_phone_verification: true,
        payment_requires_internet: true,
      },
      userData: {
        ...responseData,
        method: "mobile_phone",
        is_verified: true,
        in_upgrade: true,
        payment_url: "https://payment.example.com/pay/1",
      },
    });
    validateToken.mockReturnValue(true);
    props = withLegacyOutcome(props);
    wrapper = shallow(<PaymentStatus {...props} />, {
      context: loadingContextValue,
    });
    await tick();
    expect(
      wrapper.find(".payment-status-row-3 .button").at(0).props().to,
    ).toEqual("/default/status");
    wrapper.find(".payment-status-row-3 .button").at(0).simulate("click");
    expect(wrapper.instance().props.setUserData).toHaveBeenCalledWith(
      expect.objectContaining({mustLogin: true, proceedToPayment: true}),
    );
    expect(mockCookiesSet).toHaveBeenCalledWith("default_mustLogin", true, {
      path: "/",
      maxAge: 60,
    });
    expect(mockCookiesSet).toHaveBeenCalledWith(
      "default_proceedToPayment",
      true,
      {path: "/", maxAge: 60},
    );
    expect(props.authenticate).toHaveBeenCalledWith(true);
  });

  it("should clear in_upgrade even when the cancel response omits it", async () => {
    props = createTestProps({
      params: {status: "failed"},
      settings: {
        subscriptions: true,
        mobile_phone_verification: true,
        payment_requires_internet: true,
      },
      userData: {
        ...responseData,
        method: "mobile_phone",
        is_verified: true,
        in_upgrade: true,
        payment_url: "https://payment.example.com/pay/1",
      },
    });
    validateToken.mockReturnValue(true);
    // The cancel API response does not echo back in_upgrade.
    cancelUpgradePlan.mockResolvedValue({});
    props = withLegacyOutcome(props);
    wrapper = shallow(<PaymentStatus {...props} />, {
      context: loadingContextValue,
    });
    await tick();
    wrapper.find(".payment-status-row-4 .button").simulate("click", {});
    await tick();
    expect(props.setUserData).toHaveBeenCalledWith({
      ...props.userData,
      in_upgrade: false,
      payment_outcome: undefined,
      proceedToPayment: false,
      order_id: null,
      payment_id: null,
      payment_gateway: null,
      payment_url: null,
      payment_return_url: null,
      payment_requires_internet: null,
      payment_iframe: null,
      remaining_payment_attempts: undefined,
      payment_blocked: undefined,
      payment_warning: undefined,
      mustLogin: undefined,
      mustLogout: true,
      captivePortalLogoutOnly: true,
    });
  });

  it("should clear the persisted proceedToPayment flag when abandoning an upgrade", async () => {
    const mockCookiesRemove = jest.fn();
    props = createTestProps({
      params: {status: "failed"},
      settings: {
        subscriptions: true,
        mobile_phone_verification: true,
        payment_requires_internet: true,
      },
      userData: {
        ...responseData,
        method: "mobile_phone",
        is_verified: true,
        in_upgrade: true,
        payment_url: "https://payment.example.com/pay/1",
      },
      cookies: {
        set: jest.fn(),
        get: jest.fn(),
        remove: mockCookiesRemove,
      },
    });
    localStorage.setItem("default_proceedToPayment", "true");
    storePaymentReturnContext(props.userData, props.settings, props.orgSlug);
    validateToken.mockReturnValue(true);
    cancelUpgradePlan.mockResolvedValue({
      in_upgrade: false,
      payment_url: null,
    });
    props = withLegacyOutcome(props);
    wrapper = shallow(<PaymentStatus {...props} />, {
      context: loadingContextValue,
    });
    await tick();
    wrapper.find(".payment-status-row-4 .button").simulate("click", {});
    await tick();
    expect(cancelUpgradePlan).toHaveBeenCalledWith(
      props.orgSlug,
      props.userData.auth_token || props.userData.key,
      props.language,
    );
    expect(props.setUserData).toHaveBeenCalledWith({
      ...props.userData,
      in_upgrade: false,
      payment_outcome: undefined,
      proceedToPayment: false,
      order_id: null,
      payment_id: null,
      payment_gateway: null,
      payment_url: null,
      payment_return_url: null,
      payment_requires_internet: null,
      payment_iframe: null,
      remaining_payment_attempts: undefined,
      payment_blocked: undefined,
      payment_warning: undefined,
      mustLogin: undefined,
      mustLogout: true,
      captivePortalLogoutOnly: true,
    });
    expect(props.navigate).toHaveBeenCalledWith("/default/status");
    expect(props.logout).not.toHaveBeenCalled();
    // Stale flag must be cleared, otherwise a later status reload could
    // wrongly force the user back into the payment flow.
    expect(mockCookiesRemove).toHaveBeenCalledWith("default_proceedToPayment", {
      path: "/",
    });
    expect(localStorage.getItem("default_proceedToPayment")).toBeNull();
    expect(takePaymentReturnContext(props.orgSlug)).toBe(null);
  });

  it("does not update Redux or navigate after cancellation finishes unmounted", async () => {
    let resolveCancellation;
    props = createTestProps({
      params: {status: "failed"},
      settings: {
        subscriptions: true,
        mobile_phone_verification: true,
        payment_requires_internet: true,
      },
      userData: {
        ...responseData,
        method: "mobile_phone",
        is_verified: true,
        in_upgrade: true,
        username: "cancelled-buyer",
        order_id: "cancelled-order",
        payment_id: "cancelled-payment",
        payment_url: "https://payment.example.com/pay/1",
      },
    });
    storePaymentReturnContext(props.userData, props.settings, props.orgSlug);
    cancelUpgradePlan.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveCancellation = resolve;
        }),
    );
    wrapper = shallow(<PaymentStatus {...props} />, {
      context: loadingContextValue,
      disableLifecycleMethods: true,
    });
    const cancellation = wrapper.instance().backToStatus();
    wrapper.unmount();
    resolveCancellation({});
    await cancellation;
    expect(cancelUpgradePlan).toHaveBeenCalledWith(
      props.orgSlug,
      props.userData.auth_token || props.userData.key,
      props.language,
      "cancelled-order",
    );
    expect(props.setUserData).not.toHaveBeenCalled();
    expect(props.navigate).not.toHaveBeenCalled();
    expect(readPaymentReturnContext(props.orgSlug)).toEqual(
      expect.objectContaining({
        username: "cancelled-buyer",
        orderId: "cancelled-order",
        paymentId: "cancelled-payment",
      }),
    );
  });

  it("should silently ignore a 404 when cancelling an non-existent upgrade", async () => {
    const spyToastError = jest.spyOn(toast, "error");
    props = createTestProps({
      params: {status: "failed"},
      settings: {
        subscriptions: true,
        mobile_phone_verification: true,
        payment_requires_internet: true,
      },
      userData: {
        ...responseData,
        method: "mobile_phone",
        is_verified: true,
        in_upgrade: true,
        payment_url: "https://payment.example.com/pay/1",
      },
    });
    validateToken.mockReturnValue(true);
    cancelUpgradePlan.mockRejectedValue({response: {status: 404}});
    props = withLegacyOutcome(props);
    wrapper = shallow(<PaymentStatus {...props} />, {
      context: loadingContextValue,
    });
    await tick();
    wrapper.find(".payment-status-row-4 .button").simulate("click", {});
    await tick();
    // The order does not existing on OpenWISP
    expect(spyToastError).not.toHaveBeenCalled();
    expect(logError).not.toHaveBeenCalled();
    expect(props.setUserData).toHaveBeenCalledWith({
      ...props.userData,
      in_upgrade: false,
      payment_outcome: undefined,
      proceedToPayment: false,
      order_id: null,
      payment_id: null,
      payment_gateway: null,
      payment_url: null,
      payment_return_url: null,
      payment_requires_internet: null,
      payment_iframe: null,
      remaining_payment_attempts: undefined,
      payment_blocked: undefined,
      payment_warning: undefined,
      mustLogin: undefined,
      mustLogout: true,
      captivePortalLogoutOnly: true,
    });
    expect(props.navigate).toHaveBeenCalledWith("/default/status");
  });

  it("should surface a 404 that carries response_code NOT_FOUND", async () => {
    // Our own server also answers 404 for an unknown organization slug, in
    // that shape. That must not be swallowed as "nothing to cancel".
    const spyToastError = jest.spyOn(toast, "error");
    props = createTestProps({
      params: {status: "failed"},
      settings: {subscriptions: true, mobile_phone_verification: true},
      userData: {
        ...responseData,
        method: "mobile_phone",
        is_verified: true,
        in_upgrade: true,
        payment_url: "https://payment.example.com/pay/1",
      },
    });
    validateToken.mockReturnValue(true);
    cancelUpgradePlan.mockRejectedValue({
      response: {status: 404, data: {response_code: "NOT_FOUND"}},
    });
    props = withLegacyOutcome(props);
    wrapper = shallow(<PaymentStatus {...props} />, {
      context: loadingContextValue,
    });
    await tick();
    wrapper.find(".payment-status-row-4 .button").simulate("click", {});
    await tick();
    expect(spyToastError).toHaveBeenCalledTimes(1);
    expect(logError).toHaveBeenCalledWith(
      {response: {status: 404, data: {response_code: "NOT_FOUND"}}},
      "Error while cancelling plan upgrade",
    );
    expect(props.setUserData).not.toHaveBeenCalled();
    expect(props.navigate).not.toHaveBeenCalled();
  });

  it("does not send an old order cancellation after the current purchase changes", async () => {
    const originalPurchase = {
      ...responseData,
      in_upgrade: true,
      order_id: "order-a",
      payment_id: "payment-a",
      payment_outcome: {
        status: "failed",
        order_id: "order-a",
        payment_id: "payment-a",
        remaining_payment_attempts: 1,
      },
    };
    props = createTestProps({
      userData: originalPurchase,
      params: {status: "failed"},
    });
    wrapper = shallow(<PaymentStatus {...props} />, {
      context: loadingContextValue,
      disableLifecycleMethods: true,
    });
    wrapper.setProps({
      userData: {
        ...originalPurchase,
        order_id: "order-b",
        payment_id: "payment-b",
        payment_outcome: undefined,
      },
    });

    await wrapper.instance().backToStatus();

    expect(cancelUpgradePlan).not.toHaveBeenCalled();
    expect(props.setUserData).not.toHaveBeenCalled();
    expect(props.navigate).not.toHaveBeenCalled();
    wrapper.unmount();
  });

  it("clears every attempt when cancellation succeeds for their order", async () => {
    let resolveCancellation;
    const originalPurchase = {
      ...responseData,
      in_upgrade: true,
      order_id: "order-1",
      payment_id: "attempt-a",
      payment_url: "https://payments.example/attempt-a",
      payment_return_url: "https://payments.example/return-a",
    };
    props = createTestProps({
      userData: originalPurchase,
      params: {status: "failed"},
    });
    cancelUpgradePlan.mockReturnValue(
      new Promise((resolve) => {
        resolveCancellation = resolve;
      }),
    );
    wrapper = shallow(<PaymentStatus {...props} />, {
      context: loadingContextValue,
      disableLifecycleMethods: true,
    });

    const cancellation = wrapper.instance().backToStatus();
    wrapper.setProps({
      userData: {
        ...originalPurchase,
        payment_id: "attempt-b",
        payment_url: "https://payments.example/attempt-b",
        payment_return_url: "https://payments.example/return-b",
      },
    });
    resolveCancellation({
      username: originalPurchase.username,
      order_id: "order-1",
      in_upgrade: false,
    });
    await cancellation;

    expect(props.setUserData).toHaveBeenCalledWith(
      expect.objectContaining({
        order_id: null,
        payment_id: null,
        payment_gateway: null,
        payment_url: null,
        payment_return_url: null,
        in_upgrade: false,
      }),
    );
    expect(props.navigate).toHaveBeenCalledWith("/default/status");
    wrapper.unmount();
  });

  it("preserves a separate pending purchase returned by order cancellation", async () => {
    const originalPurchase = {
      ...responseData,
      in_upgrade: true,
      order_id: "order-a",
      payment_id: "attempt-a",
      payment_requires_internet: false,
    };
    const separatePurchase = {
      ...responseData,
      order_id: "order-b",
      payment_id: "attempt-b",
      payment_gateway: "offline",
      payment_requires_internet: false,
      payment_url: "https://payments.example/order-b",
      in_upgrade: true,
    };
    props = createTestProps({
      userData: originalPurchase,
      params: {status: "failed"},
    });
    cancelUpgradePlan.mockResolvedValue(separatePurchase);
    wrapper = shallow(<PaymentStatus {...props} />, {
      context: loadingContextValue,
      disableLifecycleMethods: true,
    });

    await wrapper.instance().backToStatus();

    expect(props.setUserData).toHaveBeenCalledWith(
      expect.objectContaining({
        order_id: "order-b",
        payment_id: "attempt-b",
        payment_url: "https://payments.example/order-b",
        in_upgrade: true,
      }),
    );
    expect(props.setUserData).not.toHaveBeenCalledWith(
      expect.objectContaining({in_upgrade: false}),
    );
    expect(props.navigate).toHaveBeenCalledWith("/default/status");
    wrapper.unmount();
  });

  it("refreshes current account data after a stale cancellation 404", async () => {
    const originalPurchase = {
      ...responseData,
      in_upgrade: true,
      order_id: "order-1",
      payment_id: "attempt-a",
      payment_url: "https://payments.example/attempt-a",
    };
    const refreshedUser = {
      ...responseData,
      in_upgrade: false,
      order_id: null,
      payment_id: null,
      payment_url: null,
    };
    props = createTestProps({
      userData: originalPurchase,
      params: {status: "failed"},
    });
    cancelUpgradePlan.mockRejectedValue({response: {status: 404}});
    validateToken.mockImplementation(
      async (_cookies, _orgSlug, setValidatedUserData) => {
        setValidatedUserData(refreshedUser);
        return true;
      },
    );
    wrapper = shallow(<PaymentStatus {...props} />, {
      context: loadingContextValue,
      disableLifecycleMethods: true,
    });

    await wrapper.instance().backToStatus();

    expect(validateToken).toHaveBeenCalledTimes(1);
    expect(props.setUserData).toHaveBeenCalledWith(
      expect.objectContaining({
        order_id: null,
        payment_id: null,
        payment_url: null,
        in_upgrade: false,
      }),
    );
    expect(props.navigate).toHaveBeenCalledWith("/default/status");
    wrapper.unmount();
  });

  it("preserves a pending upgrade and allows cancellation to be retried after an error", async () => {
    const spyToastError = jest.spyOn(toast, "error");
    props = createTestProps({
      params: {status: "failed"},
      settings: {subscriptions: true, mobile_phone_verification: true},
      userData: {
        ...responseData,
        method: "mobile_phone",
        is_verified: true,
        in_upgrade: true,
        payment_url: "https://payment.example.com/pay/1",
      },
    });
    validateToken.mockReturnValue(true);
    cancelUpgradePlan.mockRejectedValueOnce({response: {status: 500}});
    cancelUpgradePlan.mockResolvedValueOnce({});
    props = withLegacyOutcome(props);
    wrapper = shallow(<PaymentStatus {...props} />, {
      context: loadingContextValue,
    });
    await tick();
    localStorage.setItem("default_proceedToPayment", "true");
    storePaymentReturnContext(props.userData, props.settings, props.orgSlug);
    wrapper.find(".payment-status-row-4 .button").simulate("click", {});
    await tick();
    expect(spyToastError).toHaveBeenCalledTimes(1);
    expect(logError).toHaveBeenCalledWith(
      {response: {status: 500}},
      "Error while cancelling plan upgrade",
    );
    expect(props.setUserData).not.toHaveBeenCalled();
    expect(props.navigate).not.toHaveBeenCalled();
    expect(localStorage.getItem("default_proceedToPayment")).toBe("true");
    expect(takePaymentReturnContext(props.orgSlug)).toEqual(
      expect.objectContaining({
        inUpgrade: true,
        paymentRequiresInternet: false,
      }),
    );
    wrapper.find(".payment-status-row-4 .button").simulate("click", {});
    await tick();
    expect(cancelUpgradePlan).toHaveBeenCalledTimes(2);
    expect(props.setUserData).toHaveBeenCalledWith(
      expect.objectContaining({in_upgrade: false, payment_url: null}),
    );
    expect(props.navigate).toHaveBeenCalledWith("/default/status");
  });

  it("offers cancellation retry after a cancelled gateway return fails", async () => {
    props = createTestProps({
      params: {status: "cancelled"},
      isAuthenticated: true,
      userData: {
        ...responseData,
        method: "mobile_phone",
        is_verified: true,
        in_upgrade: true,
        payment_url: "https://payment.example.com/pay/1",
      },
    });
    validateToken.mockResolvedValue(true);
    cancelUpgradePlan.mockRejectedValueOnce(new Error("Network error"));
    cancelUpgradePlan.mockResolvedValueOnce({});
    props = withLegacyOutcome(props, "cancelled");
    wrapper = shallow(<PaymentStatus {...props} />, {
      context: loadingContextValue,
    });
    await tick();
    expect(props.setUserData).not.toHaveBeenCalled();
    expect(props.navigate).not.toHaveBeenCalled();
    expect(wrapper.find(Loader)).toHaveLength(0);
    expect(wrapper.find("button.button.full")).toHaveLength(1);
    wrapper.find("button.button.full").simulate("click");
    await tick();
    expect(cancelUpgradePlan).toHaveBeenCalledTimes(2);
    expect(props.navigate).toHaveBeenCalledWith("/default/status");
  });

  it("should hide the continue button if the payment url is not available", async () => {
    props = createTestProps({
      params: {status: "failed"},
      settings: {subscriptions: true, mobile_phone_verification: true},
      userData: {
        ...responseData,
        method: "mobile_phone",
        is_verified: true,
        in_upgrade: true,
        payment_url: null,
      },
    });
    validateToken.mockReturnValue(true);
    cancelUpgradePlan.mockResolvedValue({
      in_upgrade: false,
      payment_url: null,
    });
    props = withLegacyOutcome(props);
    wrapper = shallow(<PaymentStatus {...props} />, {
      context: loadingContextValue,
    });
    await tick();
    expect(wrapper.find("Navigate").length).toEqual(0);
    expect(wrapper.find(".payment-status-row-3").length).toEqual(0);
    expect(wrapper.find(".payment-status-row-4 .button").length).toEqual(1);
  });

  it("should redirect to status if verified and not upgrading", async () => {
    props = createTestProps({
      params: {status: "failed"},
      settings: {subscriptions: true, mobile_phone_verification: true},
      userData: {
        ...responseData,
        method: "mobile_phone",
        is_verified: true,
      },
    });
    validateToken.mockReturnValue(true);
    props = withLegacyOutcome(props);
    wrapper = shallow(<PaymentStatus {...props} />, {
      context: loadingContextValue,
    });
    await tick();
    expect(wrapper.find("Navigate").length).toEqual(1);
    expect(wrapper.find("Navigate").props().to).toEqual("/default/status");
  });

  it("should redirect to login if not authenticated", async () => {
    const spyToast = jest.spyOn(toast, "success");
    props = createTestProps({
      params: {status: "failed"},
      settings: {
        subscriptions: true,
        mobile_phone_verification: true,
      },
      isAuthenticated: false,
    });
    validateToken.mockReturnValue(true);
    props = withLegacyOutcome(props);
    wrapper = shallow(<PaymentStatus {...props} />, {
      context: loadingContextValue,
    });
    await tick();
    expect(wrapper.find("Navigate").length).toEqual(1);
    expect(wrapper.find("Navigate").props().to).toEqual("/default/status");
    expect(spyToast.mock.calls.length).toBe(0);
  });

  it("should redirect to status if result is not one of the expected values", async () => {
    const spyToast = jest.spyOn(toast, "success");
    props = createTestProps({
      params: {status: "unexpected"},
      settings: {
        subscriptions: true,
        mobile_phone_verification: true,
      },
    });
    validateToken.mockReturnValue(true);
    wrapper = shallow(<PaymentStatus {...props} />, {
      context: loadingContextValue,
    });
    await tick();
    expect(wrapper.find("Navigate").length).toEqual(1);
    expect(wrapper.find("Navigate").props().to).toEqual("/default/status");
    expect(spyToast.mock.calls.length).toBe(0);
  });

  it("should redirect to status page if draft and not bank_card", async () => {
    const spyToast = jest.spyOn(toast, "success");
    props = createTestProps({
      userData: {...responseData, is_verified: false, method: "mobile_phone"},
      params: {status: "draft"},
    });
    validateToken.mockReturnValue(true);
    wrapper = shallow(<PaymentStatus {...props} />, {
      context: loadingContextValue,
    });
    await tick();
    expect(wrapper.find("Navigate").length).toEqual(1);
    expect(wrapper.find("Navigate").props().to).toEqual("/default/status");
    expect(spyToast.mock.calls.length).toBe(0);
  });

  it("should redirect to status page if draft and verified", async () => {
    const spyToast = jest.spyOn(toast, "success");
    props = createTestProps({
      userData: {...responseData, is_verified: true},
      params: {status: "draft"},
    });
    validateToken.mockReturnValue(true);
    wrapper = shallow(<PaymentStatus {...props} />, {
      context: loadingContextValue,
    });
    await tick();
    expect(wrapper.find("Navigate").length).toEqual(1);
    expect(wrapper.find("Navigate").props().to).toEqual("/default/status");
    expect(spyToast.mock.calls.length).toBe(0);
  });

  it("should redirect to status page if token is not valid", async () => {
    const spyToast = jest.spyOn(toast, "success");
    props = createTestProps({
      userData: {...responseData, is_verified: false},
      params: {status: "draft"},
    });
    validateToken.mockReturnValue(false);
    wrapper = shallow(<PaymentStatus {...props} />, {
      context: loadingContextValue,
    });
    await tick();
    expect(wrapper.find("Navigate").length).toEqual(1);
    expect(wrapper.find("Navigate").props().to).toEqual("/default/status");
    expect(spyToast.mock.calls.length).toBe(0);
    expect(wrapper.instance().props.setUserData).not.toHaveBeenCalled();
  });

  it("should call logout correctly when clicking on logout button from draft", async () => {
    props = createTestProps({
      userData: {...responseData, is_verified: false},
      params: {status: "draft"},
    });
    validateToken.mockReturnValue(true);
    wrapper = shallow(<PaymentStatus {...props} />, {
      context: loadingContextValue,
    });
    await tick();
    expect(wrapper.find("button.button.full")).toHaveLength(1);
    wrapper.find("button.button.full").simulate("click", {});
    expect(wrapper.instance().props.setUserData).toHaveBeenCalledWith({
      ...responseData,
      mustLogout: true,
      payment_url: null,
    });
    expect(props.navigate).toHaveBeenCalledWith(`/${props.orgSlug}/status`);
  });

  it("should render draft correctly", async () => {
    props = createTestProps({
      userData: {...responseData, is_verified: false},
      params: {status: "draft"},
    });
    validateToken.mockReturnValue(true);
    wrapper = shallow(<PaymentStatus {...props} />, {
      context: loadingContextValue,
    });
    await tick();
    expect(wrapper).toMatchSnapshot();
    expect(wrapper.instance().props.setUserData).toHaveBeenCalledWith({
      ...responseData,
      mustLogin: true,
    });
  });

  it("should show a copyable payment link on a paid signup draft", async () => {
    const paymentUrl = "https://payment.example.com/pay/1?order=123";
    const paymentReturnUrl =
      "https://wifi.example.com/default/login?n=pay&sid=secret";
    props = createTestProps({
      userData: {
        ...responseData,
        is_verified: false,
        payment_url: paymentUrl,
        payment_return_url: paymentReturnUrl,
      },
      params: {status: "draft"},
    });
    expect(props.page).toEqual({timeout: 10, max_attempts: 3});
    validateToken.mockReturnValue(true);
    wrapper = shallow(<PaymentStatus {...props} />, {
      context: loadingContextValue,
    });
    await tick();
    const input = wrapper.find("input#payment-link");
    const copyButton = wrapper.find("button.payment-link-copy");
    expect(input).toHaveLength(1);
    expect(input.prop("value")).toEqual(paymentReturnUrl);
    expect(input.prop("readOnly")).toEqual(true);
    expect(input.prop("title")).toEqual(t`PAY_LINK_COPY_HINT`);
    expect(input.prop("disabled")).toBeUndefined();
    expect(copyButton.prop("type")).toEqual("button");
    expect(copyButton.hasClass("partial")).toEqual(true);
    expect(copyButton.text()).toEqual(t`PAY_LINK_COPY_BTN`);
    expect(
      copyButton.find(".payment-link-copy-icon").prop("aria-hidden"),
    ).toEqual("true");
    expect(input.prop("aria-describedby")).toEqual("payment-link-help");
    expect(copyButton.prop("aria-label")).toEqual(t`PAY_LINK_COPY_BTN`);
    expect(copyButton.find(".payment-link-copy-label").text()).toEqual(
      t`PAY_LINK_COPY_BTN`,
    );
    expect(
      copyButton
        .find(".payment-link-copy-icon")
        .hasClass("payment-link-copy-label"),
    ).toEqual(false);
    expect(wrapper.find(".payment-instructions")).toHaveLength(2);
    expect(
      wrapper
        .find(".payment-instructions")
        .at(0)
        .prop("dangerouslySetInnerHTML"),
    ).toEqual({
      __html:
        "<p>You have <strong>10 minutes</strong> to complete your payment. Make sure you're ready before proceeding.</p><p>Copy the payment link below. If this window closes, you can paste the link into your browser to continue.</p>",
    });
    expect(
      wrapper
        .find(".payment-instructions")
        .at(1)
        .prop("dangerouslySetInnerHTML"),
    ).toEqual({
      __html:
        "<p>If you run out of time, log in again to retry. You have up to <strong>3 attempts</strong>.</p>",
    });
    expect(input.prop("aria-describedby")).toEqual("payment-link-help");
    expect(wrapper.find("#payment-link-help").exists()).toEqual(true);
    const content = wrapper.find(".main-column > .inner").children();
    expect(content.at(1).hasClass("payment-instructions")).toEqual(true);
    expect(content.at(2).hasClass("payment-link")).toEqual(true);
    expect(content.at(3).hasClass("payment-instructions")).toEqual(true);
  });

  it("should hide and refuse to copy a missing payment return link", async () => {
    const writeText = jest.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: {writeText},
    });
    const successToast = jest.spyOn(toast, "success");
    props = createTestProps({
      userData: {
        ...responseData,
        is_verified: false,
        payment_url: "https://payment.example.com/pay/1?order=123",
        payment_return_url: null,
      },
      params: {status: "draft"},
    });
    validateToken.mockReturnValue(true);
    wrapper = shallow(<PaymentStatus {...props} />, {
      context: loadingContextValue,
    });
    await tick();
    expect(wrapper.find("#payment-link-help")).toHaveLength(0);
    expect(wrapper.find("input#payment-link")).toHaveLength(0);
    expect(wrapper.find("button.payment-link-copy")).toHaveLength(0);
    expect(wrapper.find(".payment-instructions")).toHaveLength(1);
    await wrapper.instance().copyPaymentReturnUrl();
    expect(writeText).not.toHaveBeenCalled();
    expect(successToast).not.toHaveBeenCalled();
  });

  it("should copy the payment link when the input or button is clicked", async () => {
    const paymentUrl = "https://payment.example.com/pay/1?order=123";
    const paymentReturnUrl =
      "https://wifi.example.com/default/login?n=pay&sid=secret";
    const writeText = jest.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: {writeText},
    });
    const successToast = jest.spyOn(toast, "success");
    props = createTestProps({
      userData: {
        ...responseData,
        is_verified: false,
        payment_url: paymentUrl,
        payment_return_url: paymentReturnUrl,
      },
      params: {status: "draft"},
    });
    validateToken.mockReturnValue(true);
    wrapper = shallow(<PaymentStatus {...props} />, {
      context: loadingContextValue,
    });
    await tick();
    await wrapper.find("input#payment-link").prop("onClick")();
    await wrapper.find("button.payment-link-copy").prop("onClick")();
    expect(writeText).toHaveBeenNthCalledWith(1, paymentReturnUrl);
    expect(writeText).toHaveBeenNthCalledWith(2, paymentReturnUrl);
    expect(writeText).not.toHaveBeenCalledWith(paymentUrl);
    expect(successToast).toHaveBeenCalledWith(t`PAY_LINK_COPIED`, {
      autoClose: 3000,
    });
    expect(props.authenticate).not.toHaveBeenCalled();
    expect(props.navigate).not.toHaveBeenCalled();
  });

  it("should wait for clipboard success before confirming the copy", async () => {
    const paymentReturnUrl =
      "https://wifi.example.com/default/login?n=pay&sid=secret";
    let resolveCopy;
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: {
        writeText: jest.fn(
          () =>
            new Promise((resolve) => {
              resolveCopy = resolve;
            }),
        ),
      },
    });
    const successToast = jest.spyOn(toast, "success");
    props = createTestProps({
      userData: {
        ...responseData,
        is_verified: false,
        payment_url: "https://payment.example.com/pay/1?order=123",
        payment_return_url: paymentReturnUrl,
      },
      params: {status: "draft"},
    });
    validateToken.mockReturnValue(true);
    wrapper = shallow(<PaymentStatus {...props} />, {
      context: loadingContextValue,
    });
    await tick();
    const copy = wrapper.instance().copyPaymentReturnUrl();
    expect(successToast).not.toHaveBeenCalled();
    resolveCopy();
    await copy;
    expect(successToast).toHaveBeenCalledWith(t`PAY_LINK_COPIED`, {
      autoClose: 3000,
    });
  });

  it("should fall back to the selected input when Clipboard API access fails", async () => {
    const paymentReturnUrl =
      "https://wifi.example.com/default/login?n=pay&sid=secret";
    const focus = jest.fn();
    const select = jest.fn();
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: {writeText: jest.fn().mockRejectedValue(new Error("Denied"))},
    });
    document.execCommand = jest.fn().mockReturnValue(true);
    const successToast = jest.spyOn(toast, "success");
    props = createTestProps({
      userData: {
        ...responseData,
        is_verified: false,
        payment_url: "https://payment.example.com/pay/1?order=123",
        payment_return_url: paymentReturnUrl,
      },
      params: {status: "draft"},
    });
    validateToken.mockReturnValue(true);
    wrapper = shallow(<PaymentStatus {...props} />, {
      context: loadingContextValue,
    });
    await tick();
    wrapper.instance().paymentReturnUrlInput.current = {focus, select};
    await wrapper.instance().copyPaymentReturnUrl();
    expect(focus).toHaveBeenCalled();
    expect(select).toHaveBeenCalled();
    expect(document.execCommand).toHaveBeenCalledWith("copy");
    expect(successToast).toHaveBeenCalledWith(t`PAY_LINK_COPIED`, {
      autoClose: 3000,
    });
  });

  it("should surface a copy error when manual copying is required", async () => {
    const paymentReturnUrl =
      "https://wifi.example.com/default/login?n=pay&sid=secret";
    const focus = jest.fn();
    const select = jest.fn();
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: {writeText: jest.fn().mockRejectedValue(new Error("Denied"))},
    });
    document.execCommand = jest.fn().mockReturnValue(false);
    const successToast = jest.spyOn(toast, "success");
    const errorToast = jest.spyOn(toast, "error");
    props = createTestProps({
      userData: {
        ...responseData,
        is_verified: false,
        payment_url: "https://payment.example.com/pay/1?order=123",
        payment_return_url: paymentReturnUrl,
      },
      params: {status: "draft"},
    });
    validateToken.mockReturnValue(true);
    wrapper = shallow(<PaymentStatus {...props} />, {
      context: loadingContextValue,
    });
    await tick();
    wrapper.instance().paymentReturnUrlInput.current = {focus, select};
    await wrapper.instance().copyPaymentReturnUrl();
    expect(focus).toHaveBeenCalled();
    expect(select).toHaveBeenCalled();
    expect(successToast).not.toHaveBeenCalled();
    expect(errorToast).toHaveBeenCalledWith(t`PAY_LINK_COPY_FAIL`);
    expect(logError).toHaveBeenCalledWith(
      expect.any(Error),
      "Unable to copy payment link",
    );
  });

  it("should not set mustLogin on draft arrival for an upgrade not requiring internet", async () => {
    props = createTestProps({
      settings: {
        subscriptions: true,
        mobile_phone_verification: true,
        payment_requires_internet: false,
      },
      userData: {
        ...responseData,
        method: "mobile_phone",
        is_verified: true,
        in_upgrade: true,
        payment_url: "https://payment.example.com/pay/1",
      },
      params: {status: "draft"},
    });
    validateToken.mockReturnValue(true);
    wrapper = shallow(<PaymentStatus {...props} />, {
      context: loadingContextValue,
    });
    await tick();
    expect(wrapper.find("Navigate").length).toEqual(0);
    const payProcButton = wrapper
      .find("Link.button.full")
      .findWhere((node) => node.text() === t`PAY_PROC_BTN`)
      .first();
    expect(payProcButton.length).toEqual(1);
    expect(wrapper.instance().props.setUserData).toHaveBeenCalledWith(
      expect.objectContaining({mustLogin: undefined}),
    );
  });

  it("should log out of captive portal (not of the app) when going back from the upgrade draft page", async () => {
    props = createTestProps({
      settings: {
        subscriptions: true,
        mobile_phone_verification: true,
        payment_requires_internet: true,
      },
      userData: {
        ...responseData,
        method: "mobile_phone",
        is_verified: true,
        in_upgrade: true,
        payment_url: "https://payment.example.com/pay/1",
      },
      params: {status: "draft"},
    });
    validateToken.mockReturnValue(true);
    wrapper = shallow(<PaymentStatus {...props} />, {
      context: loadingContextValue,
    });
    await tick();
    // componentDidMount sets mustLogin so /status performs captive-portal login on proceed
    expect(props.setUserData).toHaveBeenCalledWith(
      expect.objectContaining({mustLogin: true}),
    );
    wrapper.find("button.button.full").simulate("click", {});
    await tick();
    expect(cancelUpgradePlan).toHaveBeenCalledWith(
      props.orgSlug,
      props.userData.auth_token || props.userData.key,
      props.language,
    );
    // Clear stale flags to prevent /status redirecting back to /payment/draft
    expect(props.setUserData).toHaveBeenLastCalledWith(
      expect.objectContaining({
        in_upgrade: false,
        proceedToPayment: false,
        payment_url: null,
        payment_return_url: null,
        mustLogin: undefined,
        mustLogout: true,
        captivePortalLogoutOnly: true,
      }),
    );
    expect(props.navigate).toHaveBeenCalledWith(`/${props.orgSlug}/status`);
    // Keep WLP session intact; only tear down captive portal session
    expect(props.logout).not.toHaveBeenCalled();
  });

  it("retries an authenticated legacy failure after token refresh prepares a URL", async () => {
    const customer = {
      ...responseData,
      is_verified: true,
      method: "mobile_phone",
      in_upgrade: true,
      payment_id: "payment-1",
      payment_requires_internet: false,
    };
    props = createTestProps({
      userData: customer,
      params: {status: "failed"},
      isAuthenticated: true,
    });
    storePaymentReturnContext(customer, props.settings, props.orgSlug);
    axios.mockResolvedValueOnce({status: 200, data: {status: "failed"}});
    validateToken.mockImplementation(
      async (cookies, slug, setUserData, data) => {
        wrapper.setProps({
          userData: {...data, payment_url: "https://payments.example/retry"},
        });
        return true;
      },
    );
    wrapper = shallow(<PaymentStatus {...props} />, {
      context: loadingContextValue,
    });
    await tick();
    expect(axios).toHaveBeenCalledWith(
      expect.objectContaining({
        headers: expect.objectContaining({
          Authorization: `Bearer ${customer.key}`,
        }),
      }),
    );
    expect(wrapper.find(".payment-status-row-3 .button").prop("to")).toBe(
      "/default/payment/process",
    );
  });

  it("does not treat a verified token as proof of a successful payment", async () => {
    props = createTestProps({
      userData: {...responseData, is_verified: true},
      params: {status: "success"},
      isAuthenticated: true,
    });
    validateToken.mockResolvedValue(true);
    const successToast = jest.spyOn(toast, "success");
    wrapper = shallow(<PaymentStatus {...props} />, {
      context: loadingContextValue,
    });
    await tick();
    expect(validateToken).not.toHaveBeenCalled();
    expect(wrapper.text()).toContain(
      "Your payment status is not available yet. Please check again.",
    );
    expect(successToast).not.toHaveBeenCalled();
    expect(props.setUserData).not.toHaveBeenCalled();
  });

  it("rechecks proof when the same component navigates from draft to success", async () => {
    props = createTestProps({
      userData: {...responseData, is_verified: false},
      params: {status: "draft"},
      isAuthenticated: true,
    });
    validateToken.mockResolvedValue(true);
    wrapper = shallow(<PaymentStatus {...props} />, {
      context: loadingContextValue,
    });
    await tick();
    wrapper.setProps({
      userData: {...responseData, is_verified: true},
      params: {status: "success"},
    });
    await tick();
    expect(wrapper.text()).toContain(
      "Your payment status is not available yet. Please check again.",
    );
    expect(validateToken).toHaveBeenCalledTimes(1);
  });

  it("resolves a saved payment when navigating in place to success", async () => {
    const customer = {
      ...responseData,
      is_verified: true,
      payment_id: "payment-1",
      payment_requires_internet: false,
    };
    props = createTestProps({
      userData: customer,
      params: {status: "draft"},
      isAuthenticated: true,
    });
    validateToken.mockResolvedValue(true);
    wrapper = shallow(<PaymentStatus {...props} />, {
      context: loadingContextValue,
    });
    await tick();
    storePaymentReturnContext(customer, props.settings, props.orgSlug);
    axios.mockResolvedValueOnce({status: 200, data: {status: "success"}});
    wrapper.setProps({params: {status: "success"}});
    await tick();
    expect(axios).toHaveBeenCalledTimes(1);
    expect(wrapper.find("Navigate").prop("to")).toBe("/default/status");
  });

  it("does not use a failed outcome as proof of success", async () => {
    props = createTestProps({
      userData: {
        ...responseData,
        is_verified: true,
        payment_outcome: {status: "failed", payment_id: "payment-1"},
      },
      params: {status: "success"},
      isAuthenticated: true,
    });
    wrapper = shallow(<PaymentStatus {...props} />, {
      context: loadingContextValue,
    });
    await tick();
    expect(wrapper.text()).toContain(
      "Your payment status is not available yet. Please check again.",
    );
    expect(validateToken).not.toHaveBeenCalled();
  });

  it("keeps a verified hosted payment outcome through connected token refresh", async () => {
    const customer = {
      ...responseData,
      auth_token: responseData.key,
      is_verified: false,
      payment_id: "payment-1",
      order_id: "order-1",
      payment_requires_internet: false,
    };
    const settings = {subscriptions: true, payment_requires_internet: true};
    storePaymentReturnContext(customer, settings, "default");
    const store = createPaymentStatusStore(customer, settings);
    axios.mockResolvedValueOnce({
      status: 200,
      data: {
        status: "success",
        payment_id: "payment-1",
        order_id: "order-1",
      },
    });
    validateToken.mockImplementation(async (_cookies, _slug, setUserData) => {
      setUserData({
        ...customer,
        is_verified: true,
        radius_user_token: "fresh-radius-token",
      });
      return true;
    });

    wrapper = mount(
      <Provider store={store}>
        <LoadingContext.Provider value={loadingContextValue}>
          <MemoryRouter
            initialEntries={["/default/payment/success"]}
            future={{v7_startTransition: true, v7_relativeSplatPath: true}}
          >
            <Routes>
              <Route
                path="/default/payment/:status"
                element={<ConnectedPaymentStatus cookies={new Cookies()} />}
              />
              <Route
                path="/default/status"
                element={
                  <div className="payment-status-destination">Status</div>
                }
              />
            </Routes>
          </MemoryRouter>
        </LoadingContext.Provider>
      </Provider>,
    );
    await act(async () => {
      await tick();
      await tick();
    });
    wrapper.update();

    expect(wrapper.find("Router").prop("location").pathname).toBe(
      "/default/status",
    );
    expect(
      store.getState().organization.configuration.userData.payment_outcome,
    ).toEqual({
      status: "success",
      payment_id: "payment-1",
      order_id: "order-1",
    });
    expect(wrapper.find(".payment-status-destination")).toHaveLength(1);
    wrapper.unmount();
  });

  it("does not show old payment attempts or retry a different refreshed order", async () => {
    const customer = {
      ...responseData,
      auth_token: responseData.key,
      is_verified: true,
      in_upgrade: true,
      payment_id: "payment-1",
      order_id: "order-1",
      payment_requires_internet: false,
    };
    const settings = {subscriptions: true, payment_requires_internet: true};
    storePaymentReturnContext(customer, settings, "default");
    const store = createPaymentStatusStore(customer, settings);
    axios.mockResolvedValueOnce({
      status: 200,
      data: {
        status: "failed",
        payment_id: "payment-1",
        order_id: "order-1",
        remaining_payment_attempts: 1,
      },
    });
    validateToken.mockImplementation(async (_cookies, _slug, setUserData) => {
      setUserData({
        ...customer,
        payment_id: "payment-2",
        order_id: "order-2",
        payment_url: "https://payments.example/new-order",
        remaining_payment_attempts: 4,
      });
      return true;
    });

    wrapper = mount(
      <Provider store={store}>
        <LoadingContext.Provider value={loadingContextValue}>
          <MemoryRouter
            initialEntries={["/default/payment/failed"]}
            future={{v7_startTransition: true, v7_relativeSplatPath: true}}
          >
            <Routes>
              <Route
                path="/default/payment/:status"
                element={<ConnectedPaymentStatus cookies={new Cookies()} />}
              />
              <Route
                path="/default/status"
                element={
                  <div className="payment-status-destination">Status</div>
                }
              />
            </Routes>
          </MemoryRouter>
        </LoadingContext.Provider>
      </Provider>,
    );
    await act(async () => {
      await tick();
      await tick();
    });
    wrapper.update();

    expect(wrapper.find("Router").prop("location").pathname).toBe(
      "/default/payment/failed",
    );
    expect(
      store.getState().organization.configuration.userData.payment_outcome,
    ).toEqual(
      expect.objectContaining({
        payment_id: "payment-1",
        order_id: "order-1",
        remaining_payment_attempts: 1,
      }),
    );
    expect(wrapper.find(".payment-status-row-3")).toHaveLength(0);
    expect(wrapper.text()).not.toContain(
      "You have 1 payment attempt left for this purchase.",
    );
    expect(wrapper.text()).not.toContain(
      "You have 4 payment attempts left for this purchase.",
    );
    wrapper.unmount();
  });

  it("does not use a failed outcome with a payment ID that conflicts with return context", async () => {
    const customer = {
      ...responseData,
      auth_token: responseData.key,
      is_verified: true,
      in_upgrade: true,
      payment_id: "payment-1",
      order_id: "order-1",
      payment_url: "https://payments.example/retry",
      payment_requires_internet: false,
      payment_outcome: {
        status: "failed",
        payment_id: "payment-2",
        order_id: "order-1",
        remaining_payment_attempts: 1,
      },
    };
    storePaymentReturnContext(
      {...customer, payment_id: "payment-1"},
      props.settings,
      "default",
    );
    axios.mockResolvedValueOnce({
      status: 200,
      data: {status: "waiting", payment_id: "payment-1", order_id: "order-1"},
    });
    props = createTestProps({
      userData: customer,
      params: {status: "failed"},
      isAuthenticated: true,
    });
    wrapper = shallow(<PaymentStatus {...props} />, {
      context: loadingContextValue,
    });
    await tick();

    expect(axios).toHaveBeenCalledWith(
      expect.objectContaining({
        url: expect.stringContaining("payment-1"),
      }),
    );
    expect(wrapper.find(".payment-status-row-3")).toHaveLength(0);
    expect(props.navigate).toHaveBeenCalledWith("/default/payment/processing", {
      replace: true,
    });
  });

  it("handles a deactivated account from a 401 payment-status lookup", async () => {
    const customer = {
      ...responseData,
      auth_token: responseData.key,
      payment_id: "payment-1",
      payment_requires_internet: false,
    };
    props = createTestProps({
      userData: customer,
      params: {status: "failed"},
      isAuthenticated: true,
    });
    storePaymentReturnContext(customer, props.settings, props.orgSlug);
    axios.mockRejectedValueOnce({
      response: {
        status: 401,
        data: {
          code: "payment_abuse_deactivated",
          detail:
            "Your account was deactivated after repeated failed payments.",
        },
      },
    });
    wrapper = shallow(<PaymentStatus {...props} />, {
      context: loadingContextValue,
    });
    await tick();

    expect(handlePaymentAbuseDeactivated).toHaveBeenCalledWith(
      {
        code: "payment_abuse_deactivated",
        detail: "Your account was deactivated after repeated failed payments.",
      },
      props.cookies,
      props.orgSlug,
      props.logout,
      props.setUserData,
    );
    expect(props.navigate).toHaveBeenCalledWith(
      "/default/login?next=%2Fdefault%2Fpayment%2Ffailed",
    );
  });

  it("allows a prepared replacement payment for the same failed order", async () => {
    const failedPayment = {
      ...responseData,
      auth_token: responseData.key,
      is_verified: true,
      method: "mobile_phone",
      in_upgrade: true,
      order_id: "order-1",
      payment_id: "payment-1",
      payment_outcome: {
        status: "failed",
        order_id: "order-1",
        payment_id: "payment-1",
        remaining_payment_attempts: 1,
      },
      payment_requires_internet: false,
    };
    const preparedRetry = {
      ...failedPayment,
      payment_id: "payment-2",
      payment_url: "https://payments.example/retry",
      payment_outcome: failedPayment.payment_outcome,
    };
    const settings = {
      ...defaultConfig.settings,
      payment_requires_internet: false,
    };
    storePaymentReturnContext(failedPayment, settings, "default");
    const store = createPaymentStatusStore(preparedRetry, settings);
    axios.mockResolvedValueOnce({
      status: 200,
      data: {
        status: "failed",
        reason: "declined",
        order_id: "order-1",
        payment_id: "payment-1",
        remaining_payment_attempts: 1,
      },
    });
    validateToken.mockResolvedValue(true);

    wrapper = mountConnectedPaymentStatus(
      store,
      new Cookies(),
      "/default/payment/failed",
    );
    await act(async () => {
      await tick();
      await tick();
    });
    wrapper.update();

    expect(wrapper.find(".payment-status-row-3")).toHaveLength(1);
    expect(wrapper.find(".payment-status-row-3 a").prop("href")).toBe(
      "/default/payment/process",
    );
    expect(
      store.getState().organization.configuration.userData.payment_id,
    ).toBe("payment-2");
    wrapper.unmount();
  });

  it("redirects to status when a failed return has no common order", async () => {
    const failedPayment = {
      ...responseData,
      auth_token: responseData.key,
      is_verified: true,
      method: "mobile_phone",
      in_upgrade: true,
      payment_id: "payment-1",
      payment_outcome: {
        status: "failed",
        payment_id: "payment-1",
        remaining_payment_attempts: 1,
      },
      payment_requires_internet: false,
    };
    const preparedRetry = {
      ...failedPayment,
      payment_id: "payment-2",
      payment_url: "https://payments.example/retry",
    };
    const settings = {
      ...defaultConfig.settings,
      payment_requires_internet: false,
    };
    storePaymentReturnContext(failedPayment, settings, "default");
    const store = createPaymentStatusStore(preparedRetry, settings);
    axios.mockResolvedValueOnce({
      status: 200,
      data: {
        status: "failed",
        reason: "declined",
        payment_id: "payment-1",
        remaining_payment_attempts: 1,
      },
    });
    validateToken.mockResolvedValue(true);

    wrapper = mountConnectedPaymentStatus(
      store,
      new Cookies(),
      "/default/payment/failed",
    );
    await act(async () => {
      await tick();
      await tick();
    });
    wrapper.update();

    expect(wrapper.find(".payment-status-row-3")).toHaveLength(0);
    expect(wrapper.find("Router").prop("location").pathname).toBe(
      "/default/status",
    );
    expect(cancelUpgradePlan).not.toHaveBeenCalled();
    expect(store.getState().organization.configuration.userData).toEqual(
      preparedRetry,
    );
    wrapper.unmount();
  });

  it("uses saved cold-return context to cancel the verified upgrade order", async () => {
    const cookies = new Cookies();
    const contextUser = {
      ...responseData,
      in_upgrade: true,
      order_id: "cold-order",
      payment_id: "cold-payment",
      payment_requires_internet: false,
    };
    const settings = {
      ...defaultConfig.settings,
      payment_requires_internet: true,
    };
    storePaymentReturnContext(contextUser, settings, "default");
    sessionStorage.setItem("default_auth_token", "stored-session-token");
    const store = createPaymentStatusStore({}, settings);
    axios.mockResolvedValueOnce({
      status: 200,
      data: {
        status: "failed",
        reason: "cancelled",
        order_id: "cold-order",
        payment_id: "cold-payment",
        remaining_payment_attempts: 1,
      },
    });
    cancelUpgradePlan.mockRejectedValue({response: {status: 404}});
    validateToken.mockImplementation(
      async (_cookies, _orgSlug, setValidatedUserData) => {
        setValidatedUserData({
          ...responseData,
          in_upgrade: false,
          order_id: null,
          payment_id: null,
          payment_gateway: null,
          payment_url: null,
          payment_return_url: null,
        });
        return true;
      },
    );

    wrapper = mountConnectedPaymentStatus(
      store,
      cookies,
      "/default/payment/cancelled",
    );
    await act(async () => {
      await tick();
      await tick();
      await tick();
    });
    wrapper.update();

    expect(axios).toHaveBeenCalledWith(
      expect.objectContaining({
        headers: expect.objectContaining({
          Authorization: "Bearer stored-session-token",
        }),
      }),
    );
    expect(cancelUpgradePlan).toHaveBeenCalledWith(
      "default",
      "stored-session-token",
      "en",
      "cold-order",
    );
    expect(wrapper.find("Router").prop("location").pathname).toBe(
      "/default/status",
    );
    expect(readPaymentReturnContext("default")).toBeNull();
    wrapper.unmount();
  });

  it("shows reconciliation after a manual recheck of an unavailable success", async () => {
    const customer = {
      ...responseData,
      auth_token: responseData.key,
      is_verified: true,
      payment_id: "payment-1",
      order_id: "order-1",
      payment_requires_internet: false,
    };
    const settings = {
      ...defaultConfig.settings,
      payment_requires_internet: false,
    };
    storePaymentReturnContext(customer, settings, "default");
    const store = createPaymentStatusStore(customer, settings);
    axios
      .mockResolvedValueOnce({status: 503})
      .mockResolvedValueOnce({
        status: 200,
        data: {
          status: "success",
          payment_id: "payment-1",
          order_id: "order-1",
          reconciliation_required: true,
        },
      });
    validateToken.mockImplementation(
      async (_cookies, _orgSlug, setUserData, userData) => {
        setUserData(userData);
        return true;
      },
    );
    wrapper = mountConnectedPaymentStatus(
      store,
      new Cookies(),
      "/default/payment/success",
    );
    await act(async () => {
      await tick();
      await tick();
    });
    wrapper.update();
    expect(wrapper.text()).toContain(
      "Your payment status is not available yet. Please check again.",
    );

    await act(async () => {
      await wrapper.find("button").prop("onClick")();
      await tick();
      await tick();
    });
    wrapper.update();

    expect(wrapper.text()).toContain(
      "Your payment was received and requires review. Please contact support.",
    );
    expect(wrapper.text()).not.toContain(
      "Your payment status is not available yet. Please check again.",
    );
    expect(
      store.getState().organization.configuration.userData.mustLogout,
    ).not.toBe(true);
    expect(
      store.getState().organization.configuration.userData.repeatLogin,
    ).not.toBe(true);
    wrapper.unmount();
  });

  it("shows an exhausted failure after a manual recheck of an unavailable result", async () => {
    const customer = {
      ...responseData,
      auth_token: responseData.key,
      is_verified: true,
      in_upgrade: true,
      payment_id: "payment-1",
      order_id: "order-1",
      payment_requires_internet: false,
    };
    const settings = {
      ...defaultConfig.settings,
      payment_requires_internet: false,
    };
    storePaymentReturnContext(customer, settings, "default");
    const store = createPaymentStatusStore(customer, settings);
    axios
      .mockResolvedValueOnce({status: 503})
      .mockResolvedValueOnce({
        status: 200,
        data: {
          status: "failed",
          payment_id: "payment-1",
          order_id: "order-1",
          remaining_payment_attempts: 0,
        },
      });
    wrapper = mountConnectedPaymentStatus(
      store,
      new Cookies(),
      "/default/payment/failed",
    );
    await act(async () => {
      await tick();
      await tick();
    });
    wrapper.update();
    expect(wrapper.text()).toContain(
      "Your payment status is not available yet. Please check again.",
    );

    await act(async () => {
      await wrapper.find("button").prop("onClick")();
      await tick();
      await tick();
    });
    wrapper.update();

    expect(wrapper.text()).toContain(
      "You've used all payment attempts for this purchase.",
    );
    expect(wrapper.text()).not.toContain(
      "Your payment status is not available yet. Please check again.",
    );
    expect(validateToken).not.toHaveBeenCalled();
    wrapper.unmount();
  });

  it("sends a generic payment-status 401 to sign-in and preserves token-free context", async () => {
    const cookies = new Cookies();
    const customer = {
      ...responseData,
      auth_token: responseData.key,
      payment_id: "payment-1",
      order_id: "order-1",
      payment_requires_internet: false,
    };
    storePaymentReturnContext(customer, props.settings, "default");
    sessionStorage.setItem("default_auth_token", "expired-session-token");
    const store = createPaymentStatusStore(customer, props.settings);
    axios.mockRejectedValueOnce({
      response: {
        status: 401,
        data: {detail: "Authentication credentials were not provided."},
      },
    });
    handlePaymentStatusUnauthorized.mockImplementation((...args) =>
      jest
        .requireActual("../../utils/validate-token")
        .handlePaymentStatusUnauthorized(...args),
    );

    wrapper = mountConnectedPaymentStatus(
      store,
      cookies,
      "/default/payment/success",
    );
    await act(async () => {
      await tick();
      await tick();
    });
    wrapper.update();

    expect(wrapper.find("Router").prop("location").pathname).toBe(
      "/default/login",
    );
    expect(wrapper.find("Router").prop("location").search).toBe(
      "?next=%2Fdefault%2Fpayment%2Fsuccess",
    );
    expect(store.getState().organization.configuration.isAuthenticated).toBe(
      false,
    );
    expect(
      store.getState().organization.configuration.userData.auth_token,
    ).toBeUndefined();
    expect(readPaymentReturnContext("default")).toEqual(
      expect.objectContaining({
        orgSlug: "default",
        username: "tester",
        paymentId: "payment-1",
        orderId: "order-1",
      }),
    );
    expect(
      sessionStorage.getItem("default_payment_return_context"),
    ).not.toContain("expired-session-token");
    wrapper.unmount();
  });

  it("does not treat a non-authentication payment-status 403 as sign-in expiry", async () => {
    const customer = {
      ...responseData,
      auth_token: responseData.key,
      payment_id: "payment-1",
      order_id: "order-1",
      payment_requires_internet: false,
    };
    storePaymentReturnContext(customer, props.settings, "default");
    const store = createPaymentStatusStore(customer, props.settings);
    axios.mockRejectedValueOnce({
      response: {
        status: 403,
        data: {detail: "You do not have permission to view this payment."},
      },
    });

    wrapper = mountConnectedPaymentStatus(store, new Cookies());
    await act(async () => {
      await tick();
      await tick();
    });
    wrapper.update();

    expect(handlePaymentStatusUnauthorized).not.toHaveBeenCalled();
    expect(store.getState().organization.configuration.isAuthenticated).toBe(
      true,
    );
    expect(store.getState().organization.configuration.userData).toEqual(
      customer,
    );
    expect(wrapper.text()).toContain(
      "Your payment status is not available yet. Please check again.",
    );
    expect(wrapper.find("Router").prop("location").pathname).toBe(
      "/default/payment/failed",
    );
    expect(readPaymentReturnContext("default")).toEqual(
      expect.objectContaining({paymentId: "payment-1"}),
    );
    wrapper.unmount();
  });

  it("routes an unauthenticated success return through same-org sign-in recovery", async () => {
    const cookies = new Cookies();
    const customer = {
      ...responseData,
      payment_id: "payment-1",
      order_id: "order-1",
      payment_requires_internet: false,
    };
    storePaymentReturnContext(customer, props.settings, "default");
    const store = createPaymentStatusStore({}, props.settings);
    store.dispatch({type: SET_AUTHENTICATION_STATUS, payload: false});
    handlePaymentStatusUnauthorized.mockImplementation((...args) =>
      jest
        .requireActual("../../utils/validate-token")
        .handlePaymentStatusUnauthorized(...args),
    );

    wrapper = mountConnectedPaymentStatus(
      store,
      cookies,
      "/default/payment/success",
    );
    await act(async () => {
      await tick();
    });
    wrapper.update();

    expect(axios).not.toHaveBeenCalled();
    expect(wrapper.find("Router").prop("location").pathname).toBe(
      "/default/login",
    );
    expect(wrapper.find("Router").prop("location").search).toBe(
      "?next=%2Fdefault%2Fpayment%2Fsuccess",
    );
    expect(readPaymentReturnContext("default")).toEqual(
      expect.objectContaining({
        paymentId: "payment-1",
        orderId: "order-1",
      }),
    );
    wrapper.unmount();
  });
});
