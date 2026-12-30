/* eslint-disable prefer-promise-reject-errors */
import axios from "axios";
import {mount, shallow} from "enzyme";
import React from "react";
import PropTypes from "prop-types";
import {Cookies} from "react-cookie";
import {Provider} from "react-redux";
import {MemoryRouter, Route, Routes, useNavigate} from "react-router-dom";
import {createStore} from "redux";
import LoadingContext, {loadingContextValue} from "../../utils/loading-context";
import getConfig from "../../utils/get-config";
import PaymentProcess from "./payment-process";
import ConnectedPaymentProcess from "./index";
import tick from "../../utils/tick";
import validateToken from "../../utils/validate-token";
import loadTranslation from "../../utils/load-translation";
import {
  clearPaymentReturnContext,
  readPaymentReturnContext,
  storePaymentReturnContext,
} from "../../utils/payment";
import PaymentStatus from "../payment-status/payment-status";

jest.mock("axios");
jest.mock("../../utils/get-config");
jest.mock("../../utils/validate-token");
jest.mock("../../utils/load-translation");
jest.mock("../../utils/history");

const defaultConfig = getConfig("default", true);
const createTestProps = (props) => ({
  orgSlug: "default",
  userData: {},
  setUserData: jest.fn(),
  page: defaultConfig.components.payment_status_page,
  cookies: new Cookies(),
  settings: {subscriptions: true, payment_iframe: true},
  logout: jest.fn(),
  authenticate: jest.fn(),
  isAuthenticated: true,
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
  first_name: "",
  last_name: "",
  birth_date: null,
  location: "",
  payment_url: "https://account.openwisp.io/payment/123",
  payment_iframe: true,
};

describe("Test <PaymentProcess /> cases", () => {
  let props;
  let wrapper;
  const originalLog = console.log;

  beforeEach(() => {
    props = createTestProps();
    PaymentProcess.contextTypes = {
      setLoading: PropTypes.func,
    };
    PaymentStatus.contextTypes = {
      setLoading: PropTypes.func,
    };
    console.log = jest.fn();
    console.error = jest.fn();
    loadTranslation("en", "default");
    validateToken.mockClear();
  });

  afterEach(() => {
    clearPaymentReturnContext("default");
    jest.clearAllMocks();
    jest.resetAllMocks();
    jest.restoreAllMocks();
    console.log = originalLog;
  });

  it("should redirect if payment_url is not present", async () => {
    props = createTestProps({
      userData: {...responseData, payment_url: null},
    });
    validateToken.mockReturnValue(true);
    wrapper = shallow(<PaymentProcess {...props} />, {
      context: loadingContextValue,
    });
    await tick();
    expect(wrapper.find("Navigate").length).toEqual(1);
    expect(wrapper.find("Navigate").props().to).toEqual("/default/status");
  });

  it("redirects an unselected payment to gateway selection", async () => {
    const redirectToPaymentUrl = jest.spyOn(
      PaymentProcess.prototype,
      "redirectToPaymentUrl",
    );
    props = createTestProps({
      userData: {
        ...responseData,
        payment_id: "payment-id",
        payment_gateway: null,
        payment_requires_internet: null,
        payment_iframe: null,
      },
    });
    validateToken.mockReturnValue(true);
    wrapper = shallow(<PaymentProcess {...props} />, {
      context: loadingContextValue,
    });
    await tick();
    expect(wrapper.find("Navigate").prop("to")).toEqual(
      "/default/payment/gateway",
    );
    expect(wrapper.find("iframe")).toHaveLength(0);
    expect(redirectToPaymentUrl).not.toHaveBeenCalled();
  });

  it("redirects an unselected payment before token validation", () => {
    const redirectToPaymentUrl = jest.spyOn(
      PaymentProcess.prototype,
      "redirectToPaymentUrl",
    );
    props = createTestProps({
      userData: {
        ...responseData,
        payment_id: "payment-id",
        payment_gateway: null,
        payment_requires_internet: null,
        payment_iframe: null,
      },
    });
    wrapper = shallow(<PaymentProcess {...props} />, {
      context: loadingContextValue,
      disableLifecycleMethods: true,
    });
    expect(wrapper.state("isTokenValid")).toBe(null);
    expect(wrapper.find("Navigate").prop("to")).toEqual(
      "/default/payment/gateway",
    );
    expect(wrapper.find("iframe")).toHaveLength(0);
    expect(redirectToPaymentUrl).not.toHaveBeenCalled();
  });

  it("does not finish validation after unmounting", async () => {
    let resolveValidation;
    const setLoading = jest.fn();
    props = createTestProps({
      userData: {...responseData, in_upgrade: true},
    });
    validateToken.mockReturnValue(
      new Promise((resolve) => {
        resolveValidation = resolve;
      }),
    );
    const addEventListener = jest.spyOn(window, "addEventListener");
    wrapper = shallow(<PaymentProcess {...props} />, {
      context: {setLoading},
      disableLifecycleMethods: true,
    });
    const paymentProcess = wrapper.instance();
    const setState = jest
      .spyOn(paymentProcess, "setState")
      .mockImplementation();
    const mounting = paymentProcess.componentDidMount();
    expect(setLoading).toHaveBeenCalledWith(true, paymentProcess);
    wrapper.unmount();
    expect(setLoading).toHaveBeenLastCalledWith(false, paymentProcess);
    resolveValidation(true);
    await mounting;
    expect(setLoading).toHaveBeenCalledTimes(2);
    expect(setState).not.toHaveBeenCalled();
    expect(props.setUserData).not.toHaveBeenCalled();
    expect(readPaymentReturnContext("default")).toBeNull();
    expect(addEventListener).not.toHaveBeenCalledWith(
      "message",
      paymentProcess.handlePostMessage,
    );
  });

  it("releases loading on unmount after validation completes", async () => {
    const setLoading = jest.fn();
    props = createTestProps({userData: responseData});
    validateToken.mockResolvedValue(true);
    wrapper = shallow(<PaymentProcess {...props} />, {
      context: {setLoading},
      disableLifecycleMethods: true,
    });
    const paymentProcess = wrapper.instance();
    await paymentProcess.componentDidMount();
    wrapper.unmount();
    expect(setLoading).toHaveBeenLastCalledWith(false, paymentProcess);
  });

  it("keeps a selected internet-requiring payment on the processing page", async () => {
    props = createTestProps({
      userData: {
        ...responseData,
        payment_id: "payment-id",
        payment_gateway: "online",
        payment_requires_internet: true,
      },
    });
    validateToken.mockReturnValue(true);
    wrapper = shallow(<PaymentProcess {...props} />, {
      context: loadingContextValue,
    });
    await tick();
    expect(wrapper.find("Navigate")).toHaveLength(0);
    expect(wrapper.find("iframe")).toHaveLength(1);
  });

  it("should redirect unauthenticated users", async () => {
    props = createTestProps({
      isAuthenticated: false,
      userData: responseData,
    });
    validateToken.mockReturnValue(true);
    wrapper = shallow(<PaymentProcess {...props} />, {
      context: loadingContextValue,
    });
    await tick();
    expect(wrapper.find("Navigate").length).toEqual(1);
    expect(wrapper.find("Navigate").props().to).toEqual("/default/status");
  });

  it("should show loader if token is invalid", async () => {
    const setLoading = jest.fn();
    props = createTestProps({
      userData: responseData,
    });
    validateToken.mockReturnValue(false);
    wrapper = shallow(<PaymentProcess {...props} />, {
      context: {setLoading},
    });
    await tick();
    expect(setLoading).toHaveBeenCalledWith(false, wrapper.instance());
  });

  it("should render payment_url in iframe", async () => {
    props = createTestProps({
      userData: responseData,
    });
    validateToken.mockReturnValue(true);
    wrapper = shallow(<PaymentProcess {...props} />, {
      context: loadingContextValue,
    });
    await tick();
    expect(wrapper).toMatchSnapshot();
  });

  it("test postMessage event listener firing", async () => {
    props = createTestProps();
    const events = {};
    window.addEventListener = jest.fn((event, callback) => {
      events[event] = callback;
    });
    window.removeEventListener = jest.fn((event, callback) => {
      if (events[event] === callback) {
        events[event] = jest.fn();
      }
    });
    wrapper = shallow(<PaymentProcess {...props} />, {
      context: {setLoading: jest.fn()},
      disableLifecycleMethods: true,
    });
    const paymentProcess = wrapper.instance();
    const handlePostMessageMock = jest.fn();
    paymentProcess.handlePostMessage = handlePostMessageMock;
    paymentProcess.componentDidMount();
    await tick();
    events.message({
      type: "paymentClose",
      message: {paymentId: "paymentId"},
    });
    expect(handlePostMessageMock).toHaveBeenCalledTimes(1);
    paymentProcess.componentWillUnmount();
    events.message({
      type: "paymentClose",
      message: {paymentId: "paymentId"},
    });
    expect(handlePostMessageMock).toHaveBeenCalledTimes(1);
  });

  it("should redirect to /payment/:status on completed transaction", async () => {
    props = createTestProps({userData: responseData});
    axios.mockResolvedValueOnce({status: 200, data: {status: "success"}});
    wrapper = shallow(<PaymentProcess {...props} />, {
      context: {setLoading: jest.fn()},
      disableLifecycleMethods: true,
    });
    const {handlePostMessage} = wrapper.instance();
    await handlePostMessage({
      data: {
        type: "paymentClose",
        message: {paymentId: "paymentId"},
      },
      origin: "http://localhost",
    });
    expect(props.navigate).toHaveBeenCalledWith(
      `/${props.orgSlug}/payment/success`,
    );
  });

  it("retains the iframe payment ID and ignores duplicate close messages", async () => {
    props = createTestProps({
      userData: {
        ...responseData,
        auth_token: "token",
        in_upgrade: true,
        payment_requires_internet: false,
      },
    });
    const deviceMac = "aa:bb:cc:dd:ee:ff";
    storePaymentReturnContext(
      props.userData,
      props.settings,
      props.orgSlug,
      deviceMac,
    );
    axios.mockResolvedValue({status: 200, data: {status: "success"}});
    wrapper = shallow(<PaymentProcess {...props} />, {
      context: loadingContextValue,
      disableLifecycleMethods: true,
    });
    const event = {
      data: {type: "paymentClose", message: {paymentId: "payment-id"}},
      origin: window.location.origin,
    };
    await wrapper.instance().handlePostMessage(event);
    await wrapper.instance().handlePostMessage(event);
    expect(axios).toHaveBeenCalledTimes(1);
    expect(props.navigate).toHaveBeenCalledTimes(1);
    expect(readPaymentReturnContext("default")).toEqual({
      paymentId: "payment-id",
      inUpgrade: true,
      paymentRequiresInternet: false,
      deviceMac,
    });
  });

  it("keeps a paid iframe return available for a fulfillment check", async () => {
    props = createTestProps({
      userData: {...responseData, auth_token: "token"},
    });
    axios.mockResolvedValue({status: 200, data: {status: "processing"}});
    wrapper = shallow(<PaymentProcess {...props} />, {
      context: loadingContextValue,
      disableLifecycleMethods: true,
    });
    await wrapper.instance().handlePostMessage({
      data: {type: "paymentClose", message: {paymentId: "payment-id"}},
      origin: window.location.origin,
    });
    expect(props.navigate).toHaveBeenCalledWith("/default/payment/processing");
    expect(props.setUserData).not.toHaveBeenCalled();
    expect(readPaymentReturnContext("default").paymentId).toBe("payment-id");

    wrapper = shallow(
      <PaymentStatus {...props} params={{status: "processing"}} />,
      {
        context: loadingContextValue,
        disableLifecycleMethods: true,
      },
    );
    await wrapper.instance().componentDidMount();
    expect(axios).toHaveBeenCalledTimes(2);
    expect(props.setUserData).not.toHaveBeenCalled();
    expect(wrapper.find("button")).toHaveLength(0);
    wrapper.instance().componentWillUnmount();
  });

  it("ignores an iframe close message for an earlier payment", async () => {
    props = createTestProps({
      userData: {...responseData, payment_id: "current-payment"},
    });
    storePaymentReturnContext(props.userData, props.settings, props.orgSlug);
    wrapper = shallow(<PaymentProcess {...props} />, {
      context: loadingContextValue,
      disableLifecycleMethods: true,
    });
    await wrapper.instance().handlePostMessage({
      data: {type: "paymentClose", message: {paymentId: "old-payment"}},
      origin: window.location.origin,
    });
    expect(axios).not.toHaveBeenCalled();
    expect(props.navigate).not.toHaveBeenCalled();
    expect(readPaymentReturnContext("default").paymentId).toBe(
      "current-payment",
    );
  });

  it("uses the retained payment ID to reject a stale iframe message after refresh", async () => {
    props = createTestProps({userData: responseData});
    storePaymentReturnContext(
      {...props.userData, payment_id: "current-payment"},
      props.settings,
      props.orgSlug,
    );
    wrapper = shallow(<PaymentProcess {...props} />, {
      context: loadingContextValue,
      disableLifecycleMethods: true,
    });
    await wrapper.instance().handlePostMessage({
      data: {type: "paymentClose", message: {paymentId: "old-payment"}},
      origin: window.location.origin,
    });
    expect(axios).not.toHaveBeenCalled();
    expect(props.navigate).not.toHaveBeenCalled();
    expect(readPaymentReturnContext("default").paymentId).toBe(
      "current-payment",
    );
  });

  it.each([
    // A failed registration returns to the failed payment page.
    ["a failed registration", "failed", false, {status: "failed"}],
    // A failed upgrade returns to the failed payment page.
    ["a failed upgrade", "failed", true, {status: "failed"}],
    // A cancelled registration returns to the cancelled payment page.
    [
      "a cancelled registration",
      "cancelled",
      false,
      {status: "failed", reason: "cancelled"},
    ],
    // A cancelled upgrade returns to the cancelled payment page.
    [
      "a cancelled upgrade",
      "cancelled",
      true,
      {status: "failed", reason: "cancelled"},
    ],
  ])(
    "navigates %s to the %s payment page",
    async (_, paymentStatus, inUpgrade, payment) => {
      props = createTestProps({
        userData: {...responseData, in_upgrade: inUpgrade},
      });
      axios.mockResolvedValueOnce({status: 200, data: payment});
      wrapper = shallow(<PaymentProcess {...props} />, {
        context: {setLoading: jest.fn()},
        disableLifecycleMethods: true,
      });
      await wrapper.instance().handlePostMessage({
        data: {type: "paymentClose", message: {paymentId: "payment-id"}},
        origin: window.location.origin,
      });
      expect(props.navigate).toHaveBeenCalledWith(
        `/${props.orgSlug}/payment/${paymentStatus}`,
      );
    },
  );

  it("should handle postMessage", async () => {
    props = createTestProps();
    wrapper = shallow(<PaymentProcess {...props} />, {
      context: {setLoading: jest.fn()},
      disableLifecycleMethods: true,
    });
    const {handlePostMessage} = wrapper.instance();
    const {setLoading} = wrapper.instance().context;

    await handlePostMessage({
      data: {
        type: "showLoader",
      },
      origin: "http://localhost",
    });
    expect(setLoading).toHaveBeenCalledTimes(1);

    await handlePostMessage({
      data: {
        type: "setHeight",
        message: 800,
      },
      origin: "http://localhost",
    });
    expect(wrapper.instance().state.iframeHeight).toBe(800);
  });

  it("redirects to payment_url when the selected gateway disables iframes", async () => {
    props = createTestProps({
      userData: {...responseData, payment_iframe: false},
      settings: {...props.settings, payment_iframe: true},
    });
    validateToken.mockReturnValue(true);
    wrapper = shallow(<PaymentProcess {...props} />, {
      context: loadingContextValue,
    });
    wrapper.instance().redirectToPaymentUrl = jest.fn();
    await tick();
    expect(wrapper.instance().redirectToPaymentUrl).toHaveBeenCalledWith(
      responseData.payment_url,
    );
  });

  it("stores the selected gateway context before an external payment redirect", async () => {
    props = createTestProps({
      userData: {
        ...responseData,
        in_upgrade: true,
        payment_iframe: false,
        payment_requires_internet: false,
      },
      settings: {...props.settings, payment_requires_internet: true},
    });
    validateToken.mockReturnValue(true);
    wrapper = shallow(<PaymentProcess {...props} />, {
      context: loadingContextValue,
    });
    wrapper.instance().redirectToPaymentUrl = jest.fn();
    await tick();
    expect(readPaymentReturnContext("default")).toEqual(
      expect.objectContaining({
        inUpgrade: true,
        paymentRequiresInternet: false,
      }),
    );
  });

  it.each([true, false])(
    "stores a cold offline upgrade before presenting payment (iframe: %s)",
    async (paymentIframe) => {
      const settings = {
        ...props.settings,
        payment_requires_internet: true,
        captive_portal_supports_coa: true,
      };
      const pendingUser = {
        ...responseData,
        method: "mobile_phone",
        is_verified: true,
        in_upgrade: true,
        payment_id: "payment-id",
        payment_requires_internet: false,
        payment_iframe: paymentIframe,
      };
      let finishValidation;
      let redirectContext = null;
      props = createTestProps({userData: {}, settings});
      const deviceMac = "aa:bb:cc:dd:ee:ff";
      props.cookies.set("default_macaddr", deviceMac, {path: "/"});
      validateToken.mockImplementation(
        () =>
          new Promise((resolve) => {
            finishValidation = resolve;
          }),
      );
      const redirectToPaymentUrl = jest
        .spyOn(PaymentProcess.prototype, "redirectToPaymentUrl")
        .mockImplementation(() => {
          redirectContext = readPaymentReturnContext("default");
        });
      wrapper = shallow(<PaymentProcess {...props} />, {
        context: loadingContextValue,
      });
      expect(wrapper.find("iframe")).toHaveLength(0);
      expect(redirectToPaymentUrl).not.toHaveBeenCalled();
      wrapper.setProps({userData: pendingUser});
      finishValidation(true);
      await tick();
      const expectedContext = {
        deviceMac,
        inUpgrade: true,
        paymentId: "payment-id",
        paymentRequiresInternet: false,
      };
      expect(wrapper.find("iframe")).toHaveLength(paymentIframe ? 1 : 0);
      expect(redirectToPaymentUrl.mock.calls).toEqual(
        paymentIframe ? [] : [[pendingUser.payment_url]],
      );
      expect(redirectContext).toEqual(paymentIframe ? null : expectedContext);
      expect(readPaymentReturnContext("default")).toEqual(expectedContext);
      props.cookies.remove("default_macaddr", {path: "/"});
      const completedUser = {
        ...pendingUser,
        auth_token: "test-token",
        in_upgrade: undefined,
        payment_url: null,
        payment_requires_internet: undefined,
      };
      const statusProps = {
        ...props,
        userData: completedUser,
        params: {status: "success"},
      };
      validateToken.mockResolvedValue(true);
      axios.mockResolvedValue({status: 200, data: {status: "success"}});
      wrapper = shallow(<PaymentStatus {...statusProps} />, {
        context: loadingContextValue,
      });
      await tick();
      expect(props.setUserData).toHaveBeenCalledWith({
        ...completedUser,
        mustLogin: false,
        mustLogout: true,
        repeatLogin: true,
      });
    },
  );

  it("preserves a stored context when a cold refresh finds no pending payment", async () => {
    storePaymentReturnContext(
      {in_upgrade: true, payment_requires_internet: false},
      {},
      "default",
    );
    props = createTestProps({
      userData: {},
      settings: {...props.settings, payment_requires_internet: true},
    });
    validateToken.mockResolvedValue(true);
    wrapper = shallow(<PaymentProcess {...props} />, {
      context: loadingContextValue,
    });
    await tick();
    expect(readPaymentReturnContext("default")).toEqual({
      inUpgrade: true,
      paymentRequiresInternet: false,
    });
  });

  it("does not replace a stored context when token validation fails", async () => {
    storePaymentReturnContext(
      {in_upgrade: true, payment_requires_internet: false},
      {},
      "default",
    );
    props = createTestProps({
      userData: {},
      settings: {...props.settings, payment_requires_internet: true},
    });
    validateToken.mockResolvedValue(false);
    wrapper = shallow(<PaymentProcess {...props} />, {
      context: loadingContextValue,
    });
    await tick();
    expect(readPaymentReturnContext("default")).toEqual({
      inUpgrade: true,
      paymentRequiresInternet: false,
    });
    expect(wrapper.find("iframe")).toHaveLength(0);
  });

  it("uses the account returned by validation before connected props update", async () => {
    const pendingUser = {
      ...responseData,
      method: "mobile_phone",
      in_upgrade: true,
      payment_requires_internet: false,
    };
    props = createTestProps({
      userData: {},
      settings: {...props.settings, payment_requires_internet: true},
    });
    validateToken.mockImplementation(async (cookies, slug, setUserData) => {
      setUserData(pendingUser);
      return true;
    });
    wrapper = shallow(<PaymentProcess {...props} />, {
      context: loadingContextValue,
    });
    await tick();
    expect(readPaymentReturnContext("default")).toEqual({
      inUpgrade: true,
      paymentRequiresInternet: false,
    });
    expect(props.setUserData).toHaveBeenLastCalledWith(pendingUser);
  });

  it("presents a cold payment after Redux receives the validated account", async () => {
    const pendingUser = {
      ...responseData,
      method: "mobile_phone",
      in_upgrade: true,
      payment_requires_internet: false,
      payment_iframe: false,
    };
    const configuration = {
      slug: "default",
      userData: {},
      settings: {payment_requires_internet: true},
      isAuthenticated: true,
    };
    const store = createStore(
      (state, action) => {
        if (action.type === "SET_USER_DATA") {
          return {
            organization: {
              configuration: {
                ...state.organization.configuration,
                userData: action.payload,
              },
            },
          };
        }
        return state;
      },
      {organization: {configuration}},
    );
    validateToken.mockImplementation(async (cookies, slug, setUserData) => {
      setUserData(pendingUser);
      return true;
    });
    const redirectToPaymentUrl = jest
      .spyOn(PaymentProcess.prototype, "redirectToPaymentUrl")
      .mockImplementation(() => {
        expect(readPaymentReturnContext("default")).toEqual({
          inUpgrade: true,
          paymentRequiresInternet: false,
        });
      });
    wrapper = mount(
      <Provider store={store}>
        <LoadingContext.Provider value={loadingContextValue}>
          <MemoryRouter
            future={{v7_startTransition: true, v7_relativeSplatPath: true}}
          >
            <ConnectedPaymentProcess cookies={new Cookies()} />
          </MemoryRouter>
        </LoadingContext.Provider>
      </Provider>,
    );
    await tick();
    wrapper.update();
    expect(store.getState().organization.configuration.userData).toEqual(
      pendingUser,
    );
    expect(redirectToPaymentUrl).toHaveBeenCalledWith(pendingUser.payment_url);
    wrapper.unmount();
  });

  it("does not overwrite a stored context for an unselected gateway", async () => {
    storePaymentReturnContext(
      {in_upgrade: true, payment_requires_internet: false},
      {},
      "default",
    );
    props = createTestProps({userData: {}});
    wrapper = shallow(<PaymentProcess {...props} />, {
      context: loadingContextValue,
      disableLifecycleMethods: true,
    });
    validateToken.mockImplementation(async () => {
      wrapper.setProps({
        userData: {
          ...responseData,
          payment_id: "payment-id",
          payment_requires_internet: null,
        },
      });
      return true;
    });
    await wrapper.instance().componentDidMount();
    expect(wrapper.find("Navigate").prop("to")).toBe(
      "/default/payment/gateway",
    );
    expect(readPaymentReturnContext("default")).toEqual({
      inUpgrade: true,
      paymentRequiresInternet: false,
    });
  });

  it("preserves gateway context before an iframe token refresh", async () => {
    props = createTestProps({
      userData: {
        ...responseData,
        in_upgrade: true,
        payment_requires_internet: false,
      },
      settings: {...props.settings, payment_requires_internet: true},
    });
    wrapper = shallow(<PaymentProcess {...props} />, {
      context: loadingContextValue,
      disableLifecycleMethods: true,
    });
    validateToken.mockImplementation(async () => {
      wrapper.setProps({
        userData: {
          ...responseData,
          in_upgrade: undefined,
          payment_requires_internet: undefined,
        },
      });
      return true;
    });
    await wrapper.instance().componentDidMount();
    expect(readPaymentReturnContext("default")).toEqual(
      expect.objectContaining({
        inUpgrade: true,
        paymentRequiresInternet: false,
      }),
    );
  });

  it("preserves the initial pending context when validation clears payment fields", async () => {
    props = createTestProps({
      userData: {
        ...responseData,
        in_upgrade: true,
        payment_requires_internet: false,
      },
      settings: {...props.settings, payment_requires_internet: true},
    });
    wrapper = shallow(<PaymentProcess {...props} />, {
      context: loadingContextValue,
      disableLifecycleMethods: true,
    });
    validateToken.mockImplementation(async () => {
      wrapper.setProps({userData: {method: "mobile_phone", is_verified: true}});
      return true;
    });
    await wrapper.instance().componentDidMount();
    expect(readPaymentReturnContext("default")).toEqual({
      inUpgrade: true,
      paymentRequiresInternet: false,
    });
  });

  it("preserves the selected requirement if validation omits it", async () => {
    props = createTestProps({
      userData: {
        ...responseData,
        in_upgrade: true,
        payment_requires_internet: false,
      },
      settings: {...props.settings, payment_requires_internet: true},
    });
    wrapper = shallow(<PaymentProcess {...props} />, {
      context: loadingContextValue,
      disableLifecycleMethods: true,
    });
    validateToken.mockImplementation(async () => {
      wrapper.setProps({
        userData: {
          ...responseData,
          in_upgrade: true,
          payment_requires_internet: undefined,
        },
      });
      return true;
    });
    await wrapper.instance().componentDidMount();
    expect(readPaymentReturnContext("default")).toEqual({
      inUpgrade: true,
      paymentRequiresInternet: false,
    });
  });

  it("uses refreshed gateway metadata for a still-pending upgrade", async () => {
    props = createTestProps({
      userData: {
        ...responseData,
        in_upgrade: true,
        payment_requires_internet: true,
      },
    });
    wrapper = shallow(<PaymentProcess {...props} />, {
      context: loadingContextValue,
      disableLifecycleMethods: true,
    });
    validateToken.mockImplementation(async () => {
      wrapper.setProps({
        userData: {...props.userData, payment_requires_internet: false},
      });
      return true;
    });
    await wrapper.instance().componentDidMount();
    expect(readPaymentReturnContext("default")).toEqual({
      inUpgrade: true,
      paymentRequiresInternet: false,
    });
  });

  it("uses the organization fallback for a legacy pending payment", async () => {
    props = createTestProps({
      userData: {...responseData, in_upgrade: true},
      settings: {...props.settings, payment_requires_internet: true},
    });
    validateToken.mockResolvedValue(true);
    wrapper = shallow(<PaymentProcess {...props} />, {
      context: loadingContextValue,
    });
    await tick();
    expect(readPaymentReturnContext("default")).toEqual({
      inUpgrade: true,
      paymentRequiresInternet: true,
    });
  });

  it("renders an iframe when the selected gateway enables iframes", async () => {
    const redirectToPaymentUrl = jest
      .spyOn(PaymentProcess.prototype, "redirectToPaymentUrl")
      .mockImplementation();
    props = createTestProps({
      userData: {...responseData, payment_iframe: true},
      settings: {...props.settings, payment_iframe: false},
    });
    validateToken.mockReturnValue(true);
    wrapper = shallow(<PaymentProcess {...props} />, {
      context: loadingContextValue,
    });
    await tick();
    expect(wrapper.find("iframe")).toHaveLength(1);
    expect(redirectToPaymentUrl).not.toHaveBeenCalled();
  });

  it("redirects a legacy payment when the organization disables iframes", async () => {
    const userData = {...responseData};
    delete userData.payment_iframe;
    props = createTestProps({
      userData,
      settings: {...props.settings, payment_iframe: false},
    });
    validateToken.mockReturnValue(true);
    wrapper = shallow(<PaymentProcess {...props} />, {
      context: loadingContextValue,
    });
    wrapper.instance().redirectToPaymentUrl = jest.fn();
    await tick();
    expect(wrapper.instance().redirectToPaymentUrl).toHaveBeenCalledWith(
      responseData.payment_url,
    );
  });

  it("ignores an iframe status response after a newer checkout starts", async () => {
    props = createTestProps({
      userData: {...responseData, payment_id: "payment-a"},
    });
    storePaymentReturnContext(props.userData, props.settings, props.orgSlug);
    let finishPaymentCheck;
    axios.mockImplementation(
      () =>
        new Promise((resolve) => {
          finishPaymentCheck = resolve;
        }),
    );
    wrapper = shallow(<PaymentProcess {...props} />, {
      context: loadingContextValue,
      disableLifecycleMethods: true,
    });
    const checking = wrapper.instance().handlePostMessage({
      data: {type: "paymentClose", message: {paymentId: "payment-a"}},
      origin: window.location.origin,
    });
    wrapper.instance().componentWillUnmount();
    wrapper.unmount();
    storePaymentReturnContext(
      {...props.userData, payment_id: "payment-b"},
      props.settings,
      props.orgSlug,
    );
    finishPaymentCheck({status: 200, data: {status: "success"}});
    await checking;
    expect(readPaymentReturnContext("default").paymentId).toBe("payment-b");
    expect(props.setUserData).not.toHaveBeenCalled();
    expect(props.navigate).not.toHaveBeenCalled();
  });

  it("keeps the confirmed upgrade on the payment success route", async () => {
    const pendingUser = {
      ...responseData,
      method: "mobile_phone",
      is_verified: true,
      in_upgrade: true,
      payment_id: "payment-id",
      payment_requires_internet: true,
    };
    const configuration = {
      slug: "default",
      userData: pendingUser,
      settings: {subscriptions: true, payment_iframe: true},
      isAuthenticated: true,
    };
    const store = createStore(
      (state, action) => {
        if (action.type === "SET_USER_DATA") {
          return {
            organization: {
              configuration: {
                ...state.organization.configuration,
                userData: action.payload,
              },
            },
          };
        }
        return state;
      },
      {organization: {configuration}},
    );
    const cookies = new Cookies();
    function PaymentProcessRoute() {
      const navigate = useNavigate();
      return <ConnectedPaymentProcess cookies={cookies} navigate={navigate} />;
    }
    validateToken.mockResolvedValue(true);
    axios.mockResolvedValue({status: 200, data: {status: "success"}});
    wrapper = mount(
      <Provider store={store}>
        <LoadingContext.Provider value={loadingContextValue}>
          <MemoryRouter
            initialEntries={["/default/payment/process"]}
            future={{v7_startTransition: true, v7_relativeSplatPath: true}}
          >
            <Routes>
              <Route
                path="/default/payment/process"
                element={<PaymentProcessRoute />}
              />
              <Route path="/default/payment/success" element={<p>Success</p>} />
              <Route path="/default/status" element={<p>Status</p>} />
            </Routes>
          </MemoryRouter>
        </LoadingContext.Provider>
      </Provider>,
    );
    await tick();
    await wrapper
      .find(PaymentProcess)
      .instance()
      .handlePostMessage({
        origin: window.location.origin,
        data: {type: "paymentClose", message: {paymentId: "payment-id"}},
      });
    await tick();
    wrapper.update();
    expect(
      store.getState().organization.configuration.userData.payment_url,
    ).toBeNull();
    expect(wrapper.find("Router").prop("location").pathname).toBe(
      "/default/payment/success",
    );
    wrapper.unmount();
  });
});
