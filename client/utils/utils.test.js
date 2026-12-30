import React from "react";
import {BrowserRouter as Router} from "react-router-dom";
import axios from "axios";
import {Cookies} from "react-cookie";
import {shallow, mount} from "enzyme";
import * as dependency from "react-toastify";
import {createMemoryHistory} from "history";
import {t} from "ttag";
import authenticate from "./authenticate";
import isInternalLink from "./check-internal-links";
import customMerge from "./custom-merge";
import getParameterByName from "./get-parameter-by-name";
import renderAdditionalInfo from "./render-additional-info";
import shouldLinkBeShown from "./should-link-be-shown";
import tick from "./tick";
import validateToken from "./validate-token";
import loadTranslation from "./load-translation";
import PasswordToggleIcon from "./password-toggle";
import submitOnEnter from "./submit-on-enter";
import handleSession from "./session";
import sortOrganizations from "./sort-organizations";
import logError from "./log-error";
import needsVerify from "./needs-verify";
import loader from "./loader";
import handleChange from "./handle-change";
import redirectToPayment from "./redirect-to-payment";
import {initialState} from "../reducers/organization";
import {localStorage, sessionStorage, storageFallback} from "./storage";
import getPaymentStatusRedirectUrl from "./get-payment-status";
import withRouteProps from "./with-route-props";
import updateRegistrationMethod from "./update-registration-method";
import getPlans from "./get-plans";
import upgradePlan from "./upgrade-plan";
import cancelUpgradePlan from "./cancel-upgrade-plan";
import {
  storeValue,
  resolveStoredValue,
  clearStoredValue,
  clearCaptivePortalFlags,
} from "./synced-storage";
import {cancelUpgradePlanApiUrl, upgradePlanApiUrl} from "../constants";

jest.mock("axios");
jest.mock("./load-translation");
jest.mock("react-router-dom", () => ({
  ...jest.requireActual("react-router-dom"),
  useLocation: () => ({
    pathname: "/path",
  }),
  useNavigate: () => jest.fn(),
}));

describe("renderAdditionalInfo tests", () => {
  let text = "sample test";
  const orgSlug = "default";
  const component = "test";
  loadTranslation("en", "default");
  it("should return expected output", () => {
    let output = renderAdditionalInfo(text, orgSlug, component);
    expect(output[0]).toEqual("sample test");
    text = "sample {terms_and_conditions} test";
    output = renderAdditionalInfo(text, orgSlug, component);
    expect(output[1].props.children).toBe("terms and conditions");
    text = "sample {privacy_policy} test";
    output = renderAdditionalInfo(text, orgSlug, component);
    expect(output[1].props.children).toBe("privacy policy");
    text = "sample {privacy_policy} test {terms_and_conditions}";
    output = renderAdditionalInfo(text, orgSlug, component);
    expect(output[1].props.children).toBe("privacy policy");
    expect(output[3].props.children).toBe("terms and conditions");

    text = "{terms_and_conditions} sample {privacy_policy} test";
    output = renderAdditionalInfo(text, orgSlug, component);
    expect(output[1].props.children).toBe("terms and conditions");
    expect(output[3].props.children).toBe("privacy policy");
  });
});
describe("customMerge tests", () => {
  const arr1 = ["test1", "test2"];
  const arr2 = ["test3", "test4"];
  it("should return expected output", () => {
    expect(customMerge(arr1, arr2)).toEqual(arr2);
  });
});
describe("authenticate tests", () => {
  let cookies = {
    get: jest
      .fn()
      .mockImplementationOnce(() => true)
      .mockImplementationOnce(() => false),
  };
  const orgSlug = "test-org";
  it("should perform authentication", () => {
    expect(authenticate(cookies, orgSlug)).toEqual(true);
    expect(authenticate(cookies, orgSlug)).toEqual(false);
  });
  it("should clear cookies if sessionKey is used", () => {
    cookies = {
      remove: jest.fn(),
      get: jest.fn(),
    };
    const sessionKey = "sessionKey";
    sessionStorage.setItem(`${orgSlug}_auth_token`, sessionKey);
    expect(authenticate(cookies, orgSlug)).toBe(true);
    expect(cookies.remove).toHaveBeenCalledWith(`${orgSlug}_auth_token`, {
      path: "/",
    });
    expect(cookies.remove).toHaveBeenCalledWith(`${orgSlug}_username`, {
      path: "/",
    });
    expect(cookies.get).toHaveBeenCalledWith(`${orgSlug}_auth_token`);
  });
});
describe("isInternalLink tests", () => {
  it("should detect internal links", () => {
    expect(isInternalLink("/default/login")).toEqual(true);
    expect(isInternalLink("https://google.com")).toEqual(false);
  });
});
describe("getParameterByName tests", () => {
  it("should get parameter values", () => {
    expect(getParameterByName("username")).toBe(null);
    expect(
      getParameterByName("username", "/default/login?username=vivek"),
    ).toBe("vivek");
  });
});
describe("shouldLinkBeShown tests", () => {
  const createArgs = (link, isAuthenticated, userData) => ({
    link,
    isAuthenticated,
    userData,
  });

  it("test link.authenticated is undefined", () => {
    const {link, isAuthenticated, userData} = createArgs({}, false, {});
    expect(shouldLinkBeShown(link, isAuthenticated, userData)).toBe(true);
  });
  it("test link.authenticated is different from isAuthenticated", () => {
    const {link, isAuthenticated, userData} = createArgs(
      {authenticated: false},
      true,
      {},
    );
    expect(shouldLinkBeShown(link, isAuthenticated, userData)).toBe(false);
  });
  it("test link.authenticated is similar to isAuthenticated", () => {
    const {link, isAuthenticated, userData} = createArgs(
      {authenticated: true},
      true,
      {},
    );
    expect(shouldLinkBeShown(link, isAuthenticated, userData)).toBe(true);
  });
  it("should return false if user is unverified but authenticated and link.verified is true", () => {
    const {link, isAuthenticated, userData} = createArgs(
      {authenticated: true, verified: true},
      true,
      {is_verified: false},
    );
    expect(shouldLinkBeShown(link, isAuthenticated, userData)).toBe(false);
  });
  it("should return false if user is authenticated and userData.method is not in link.methods_only", () => {
    const {link, isAuthenticated, userData} = createArgs(
      {authenticated: true, methods_only: ["payment"]},
      true,
      {method: "mobile_phone"},
    );
    expect(shouldLinkBeShown(link, isAuthenticated, userData)).toBe(false);
  });
  it("should return true if userData.method is in link.methods_only", () => {
    const {link, isAuthenticated, userData} = createArgs(
      {authenticated: true, methods_only: ["payment"]},
      true,
      {method: "payment"},
    );
    expect(shouldLinkBeShown(link, isAuthenticated, userData)).toBe(true);
  });
  it("should return false if userData.method is in link.methods_excluded", () => {
    const {link, isAuthenticated, userData} = createArgs(
      {authenticated: true, methods_excluded: ["payment"]},
      true,
      {method: "payment"},
    );
    expect(shouldLinkBeShown(link, isAuthenticated, userData)).toBe(false);
  });
});
describe("tick tests", () => {
  it("test tick", async () => {
    jest.spyOn(process, "nextTick");
    await tick();
    expect(process.nextTick).toHaveBeenCalled();
  });
});
describe("Validate Token tests", () => {
  beforeEach(() => {
    sessionStorage.removeItem("default_auth_token");
  });

  afterEach(() => {
    jest.clearAllMocks();
    jest.resetAllMocks();
    jest.restoreAllMocks();
  });

  const getArgs = () => ({
    orgSlug: "default",
    cookies: new Cookies(),
    setUserData: jest.fn(),
    userData: {is_active: true, is_verified: null, mustLogin: true},
    logout: jest.fn(),
    language: "en",
  });
  it("should return false if token is not in the cookie", async () => {
    const {orgSlug, cookies, setUserData, userData, logout, language} =
      getArgs();
    const result = await validateToken(
      cookies,
      orgSlug,
      setUserData,
      userData,
      logout,
      language,
    );
    expect(axios.mock.calls.length).toBe(0);
    expect(result).toBe(false);
    expect(setUserData.mock.calls.length).toBe(1);
    expect(logout.mock.calls.length).toBe(1);
  });
  it("should return true for success validation", async () => {
    axios.mockImplementationOnce(() =>
      Promise.resolve({
        status: 200,
        statusText: "OK",
        data: {
          response_code: "AUTH_TOKEN_VALIDATION_SUCCESSFUL",
          radius_user_token: "o6AQLY0aQjD3yuihRKLknTn8krcQwuy2Av6MCsFB",
          username: "tester@tester.com",
          is_active: true,
          is_verified: true,
          phone_number: "+393660011222",
        },
      }),
    );
    const {orgSlug, cookies, setUserData, userData, logout, language} =
      getArgs();
    cookies.set(`${orgSlug}_auth_token`, "token");
    const result = await validateToken(
      cookies,
      orgSlug,
      setUserData,
      userData,
      logout,
      language,
    );
    expect(axios).toHaveBeenCalled();
    expect(setUserData.mock.calls.length).toBe(1);
    expect(result).toBe(true);
    expect(logout.mock.calls.length).toBe(0);
  });

  it("does not update a newer session after token validation finishes", async () => {
    axios.mockResolvedValueOnce({
      status: 200,
      data: {
        response_code: "AUTH_TOKEN_VALIDATION_SUCCESSFUL",
        username: "tester",
        radius_user_token: "fresh-radius-token",
      },
    });
    const {orgSlug, cookies, setUserData, userData, logout, language} =
      getArgs();
    cookies.set(`${orgSlug}_auth_token`, "token");
    const isCurrent = jest.fn(() => false);

    const result = await validateToken(
      cookies,
      orgSlug,
      setUserData,
      {...userData, radius_user_token: undefined},
      logout,
      language,
      isCurrent,
    );

    expect(result).toBe(false);
    expect(isCurrent).toHaveBeenCalled();
    expect(setUserData).not.toHaveBeenCalled();
    expect(logout).not.toHaveBeenCalled();
  });
  it("should return true without calling api if radius token is present", async () => {
    const {orgSlug, cookies, setUserData, userData, logout, language} =
      getArgs();
    userData.radius_user_token = "token";
    const result = await validateToken(
      cookies,
      orgSlug,
      setUserData,
      userData,
      logout,
      language,
    );
    expect(axios.mock.calls.length).toBe(0);
    expect(result).toBe(true);
    expect(setUserData.mock.calls.length).toBe(0);
    expect(logout.mock.calls.length).toBe(0);
  });
  it("should not validate again if an upgrader has a payment URL", async () => {
    const {orgSlug, cookies, setUserData, userData, logout, language} =
      getArgs();
    cookies.set(`${orgSlug}_auth_token`, "token");
    Object.assign(userData, {
      radius_user_token: "token",
      method: "mobile_phone",
      is_verified: true,
      in_upgrade: true,
      payment_url: "https://payment.example.com/pay/1",
    });
    const result = await validateToken(
      cookies,
      orgSlug,
      setUserData,
      userData,
      logout,
      language,
    );
    expect(axios).not.toHaveBeenCalled();
    expect(result).toBe(true);
    expect(setUserData).not.toHaveBeenCalled();
    expect(logout).not.toHaveBeenCalled();
  });
  it("should make api call if user is upgrading and payment_url is missing", async () => {
    axios.mockImplementationOnce(() =>
      Promise.resolve({
        status: 200,
        statusText: "OK",
        data: {
          response_code: "AUTH_TOKEN_VALIDATION_SUCCESSFUL",
          radius_user_token: "o6AQLY0aQjD3yuihRKLknTn8krcQwuy2Av6MCsFB",
          username: "tester@tester.com",
          is_active: true,
          is_verified: true,
          method: "mobile_phone",
          in_upgrade: true,
          payment_url: "https://payment.example.com/pay/2",
        },
      }),
    );
    const {orgSlug, cookies, setUserData, userData, logout, language} =
      getArgs();
    cookies.set(`${orgSlug}_auth_token`, "token");
    Object.assign(userData, {
      radius_user_token: "token",
      method: "mobile_phone",
      is_verified: true,
      in_upgrade: true,
      payment_url: null,
    });
    const result = await validateToken(
      cookies,
      orgSlug,
      setUserData,
      userData,
      logout,
      language,
    );
    expect(axios).toHaveBeenCalled();
    expect(result).toBe(true);
    expect(setUserData).toHaveBeenCalledWith(
      expect.objectContaining({
        payment_url: "https://payment.example.com/pay/2",
      }),
    );
    expect(logout.mock.calls.length).toBe(0);
  });
  it("should return false when refreshing an upgrade payment URL fails", async () => {
    const error = new Error("Network error");
    const consoleLog = jest.spyOn(global.console, "log").mockImplementation();
    axios.mockRejectedValueOnce(error);
    const {orgSlug, cookies, setUserData, userData, logout, language} =
      getArgs();
    cookies.set(`${orgSlug}_auth_token`, "token");
    userData.radius_user_token = "token";
    userData.method = "mobile_phone";
    userData.is_verified = true;
    userData.in_upgrade = true;
    userData.payment_url = null;
    const result = await validateToken(
      cookies,
      orgSlug,
      setUserData,
      userData,
      logout,
      language,
    );
    expect(axios).toHaveBeenCalledTimes(1);
    expect(result).toBe(false);
    expect(setUserData).toHaveBeenCalledWith(
      expect.objectContaining({
        mustLogout: true,
        payment_url: null,
      }),
    );
    expect(logout).not.toHaveBeenCalled();
    expect(consoleLog).toHaveBeenCalledWith(error);
  });
  it("should make api call if radius token is present but password_expired is true", async () => {
    axios.mockImplementationOnce(() =>
      Promise.resolve({
        status: 200,
        statusText: "OK",
        data: {
          response_code: "AUTH_TOKEN_VALIDATION_SUCCESSFUL",
          radius_user_token: "o6AQLY0aQjD3yuihRKLknTn8krcQwuy2Av6MCsFB",
          username: "tester@tester.com",
          is_active: true,
          is_verified: true,
          phone_number: "+393660011222",
        },
      }),
    );
    const {orgSlug, cookies, setUserData, userData, logout, language} =
      getArgs();
    cookies.set(`${orgSlug}_auth_token`, "token");
    userData.password_expired = true;
    userData.radius_user_token = "token";
    const result = await validateToken(
      cookies,
      orgSlug,
      setUserData,
      userData,
      logout,
      language,
    );
    expect(axios).toHaveBeenCalled();
    expect(setUserData.mock.calls.length).toBe(1);
    expect(result).toBe(true);
    expect(logout.mock.calls.length).toBe(0);
  });
  it("should return false when internal server error", async () => {
    const response = {
      status: 500,
      statusText: "INTERNAL_SERVER_ERROR",
      data: {
        response_code: "INTERNAL_SERVER_ERROR",
      },
    };
    const consoleLog = jest.spyOn(global.console, "log").mockImplementation();
    axios.mockImplementationOnce(() => Promise.resolve(response));
    const errorMethod = jest.spyOn(dependency.toast, "error");
    const {orgSlug, cookies, setUserData, userData, logout, language} =
      getArgs();
    const result = await validateToken(
      cookies,
      orgSlug,
      setUserData,
      userData,
      logout,
      language,
    );
    expect(axios.mock.calls.length).toBe(1);
    expect(result).toBe(false);
    expect(setUserData.mock.calls.length).toBe(1);
    expect(errorMethod).toHaveBeenCalledWith("Error occurred!");
    expect(logout).toHaveBeenCalledWith(expect.any(Cookies), "default");
    const cookiesArg = logout.mock.calls[0][0];
    expect(cookiesArg.cookies).toEqual({default_auth_token: "token"});
    expect(consoleLog).toHaveBeenCalledWith(response);
  });
  it("should show error toast on invalid token", async () => {
    const response = {
      status: 401,
      statusText: "BLANK_OR_INVALID_TOKEN",
      data: {
        response_code: "BLANK_OR_INVALID_TOKEN",
      },
    };
    axios.mockImplementationOnce(() => Promise.reject(response));
    const consoleLog = jest.spyOn(global.console, "log").mockImplementation();
    const errorMethod = jest.spyOn(dependency.toast, "error");
    const {orgSlug, cookies, setUserData, userData, logout, language} =
      getArgs();
    cookies.set(`${orgSlug}_auth_token`, "token");
    const result = await validateToken(
      cookies,
      orgSlug,
      setUserData,
      userData,
      logout,
      language,
      () => true,
      () => userData,
    );
    expect(result).toEqual(false);
    expect(errorMethod).toHaveBeenCalledWith("Error occurred!");
    expect(logout).toHaveBeenCalledWith(expect.any(Cookies), "default");
    const cookiesArg = logout.mock.calls[0][0];
    expect(cookiesArg.cookies).toEqual({default_auth_token: "token"});
    expect(setUserData.mock.calls.length).toBe(1);
    expect(consoleLog).toHaveBeenCalledWith(response);
    expect(setUserData.mock.calls.pop()).toEqual([initialState.userData]);
  });

  it("does not log out a purchase after its authentication token rotates", async () => {
    const {orgSlug, cookies, setUserData, userData, logout, language} =
      getArgs();
    const requestUserData = {
      ...userData,
      auth_token: "expired-auth-token",
      radius_user_token: undefined,
      username: "same-buyer",
      order_id: "same-order",
      payment_id: "same-payment",
    };
    const currentUserData = {
      ...requestUserData,
      auth_token: "refreshed-auth-token",
    };
    cookies.set(`${orgSlug}_auth_token`, requestUserData.auth_token);
    sessionStorage.removeItem(`${orgSlug}_auth_token`);
    axios.mockRejectedValueOnce({
      response: {
        status: 401,
        data: {detail: "Authentication failed."},
      },
    });

    const result = await validateToken(
      cookies,
      orgSlug,
      setUserData,
      requestUserData,
      logout,
      language,
      () => true,
      () => currentUserData,
    );

    expect(result).toBe(false);
    expect(logout).not.toHaveBeenCalled();
    expect(setUserData).not.toHaveBeenCalled();
  });

  it("should show error if user is locked out", async () => {
    const responseError = {
      response: {
        status: 403,
        data: {
          detail: "Your account has been locked.",
        },
      },
    };
    axios.mockImplementationOnce(() => Promise.reject(responseError));
    const errorMethod = jest.spyOn(dependency.toast, "error");
    const {orgSlug, cookies, setUserData, userData, logout} = getArgs();
    cookies.set(`${orgSlug}_auth_token`, "token");
    const result = await validateToken(
      cookies,
      orgSlug,
      setUserData,
      userData,
      logout,
    );
    expect(result).toEqual(false);
    expect(errorMethod).toHaveBeenCalledWith(
      responseError.response.data.detail,
      {
        toastId: "main_toast_id",
      },
    );
    expect(logout).toHaveBeenCalledWith(expect.any(Cookies), "default");
    const cookiesArg = logout.mock.calls[0][0];
    expect(cookiesArg.cookies).toEqual({default_auth_token: "token"});
    expect(setUserData.mock.calls.length).toBe(1);
    expect(setUserData.mock.calls.pop()).toEqual([initialState.userData]);
  });

  it("shows registration retry guidance without a logout success toast", async () => {
    const detail = "Please try registration again later.";
    axios.mockRejectedValueOnce({
      response: {
        status: 403,
        data: {code: "registration_payment_limit", detail},
      },
    });
    const errorToast = jest.spyOn(dependency.toast, "error");
    const successToast = jest.spyOn(dependency.toast, "success");
    const {orgSlug, cookies, setUserData, userData, logout} = getArgs();
    cookies.set(`${orgSlug}_auth_token`, "token");
    expect(
      await validateToken(cookies, orgSlug, setUserData, userData, logout),
    ).toBe(false);
    expect(errorToast).toHaveBeenCalledWith(detail, {toastId: "main_toast_id"});
    expect(successToast).not.toHaveBeenCalled();
    expect(logout).toHaveBeenCalledWith(cookies, orgSlug);
    expect(setUserData).toHaveBeenCalledWith(initialState.userData);
  });

  it("shows unavailable registration recovery guidance without an inactive-account logout", async () => {
    const detail = "Payment recovery is unavailable. Please contact support.";
    axios.mockRejectedValueOnce({
      response: {
        status: 403,
        data: {code: "registration_payment_unavailable", detail},
      },
    });
    const errorToast = jest.spyOn(dependency.toast, "error");
    const successToast = jest.spyOn(dependency.toast, "success");
    const {orgSlug, cookies, setUserData, userData, logout} = getArgs();
    cookies.set(`${orgSlug}_auth_token`, "token");
    expect(
      await validateToken(cookies, orgSlug, setUserData, userData, logout),
    ).toBe(false);
    expect(errorToast).toHaveBeenCalledWith(detail, {toastId: "main_toast_id"});
    expect(successToast).not.toHaveBeenCalled();
    expect(logout).toHaveBeenCalledWith(cookies, orgSlug);
    expect(setUserData).toHaveBeenCalledWith(initialState.userData);
  });

  it("does not reveal organization-specific payment restriction details", async () => {
    axios.mockRejectedValueOnce({
      response: {
        status: 403,
        data: {
          code: "payment_blocked",
          detail: "Payments are blocked in this organization.",
        },
      },
    });
    const errorToast = jest.spyOn(dependency.toast, "error");
    const {orgSlug, cookies, setUserData, userData, logout} = getArgs();
    cookies.set(`${orgSlug}_auth_token`, "token");

    await validateToken(
      cookies,
      orgSlug,
      setUserData,
      {...userData, is_verified: true},
      logout,
    );

    expect(errorToast).toHaveBeenCalledWith(
      "Payments are temporarily unavailable. Please try again later.",
      {toastId: "main_toast_id"},
    );
    expect(logout).not.toHaveBeenCalled();
  });

  it("shows the localized local time for a known payment retry time", async () => {
    const detail = "Please try registration again later.";
    const retryAt = "2032-09-15T13:45:00Z";
    axios.mockRejectedValueOnce({
      response: {
        status: 403,
        data: {code: "registration_payment_limit", detail, retry_at: retryAt},
      },
    });
    const errorToast = jest.spyOn(dependency.toast, "error");
    const {orgSlug, cookies, setUserData, userData, logout} = getArgs();
    cookies.set(`${orgSlug}_auth_token`, "token");

    await validateToken(cookies, orgSlug, setUserData, userData, logout);

    const localRetryTime = new Intl.DateTimeFormat(undefined, {
      dateStyle: "medium",
      timeStyle: "short",
    }).format(new Date(retryAt));
    expect(errorToast).toHaveBeenCalledWith(
      `${detail} You can try again after ${localRetryTime}.`,
      {toastId: "main_toast_id"},
    );
  });

  it("gives support guidance when the payment retry time is unknown", async () => {
    const detail = "Please try registration again later.";
    axios.mockRejectedValueOnce({
      response: {
        status: 403,
        data: {code: "registration_payment_limit", detail, retry_at: null},
      },
    });
    const errorToast = jest.spyOn(dependency.toast, "error");
    const {orgSlug, cookies, setUserData, userData, logout} = getArgs();
    cookies.set(`${orgSlug}_auth_token`, "token");

    await validateToken(cookies, orgSlug, setUserData, userData, logout);

    expect(errorToast).toHaveBeenCalledWith(
      `${detail} Please try again later. If you still cannot recover your purchase, contact support.`,
      {toastId: "main_toast_id"},
    );
  });

  it("clears stale credentials and shows support guidance after abuse deactivation", async () => {
    const detail =
      "Your account was deactivated after repeated failed payments.";
    axios.mockRejectedValueOnce({
      response: {
        status: 403,
        data: {code: "payment_abuse_deactivated", detail},
      },
    });
    const errorToast = jest.spyOn(dependency.toast, "error");
    const successToast = jest.spyOn(dependency.toast, "success");
    const {orgSlug, cookies, setUserData, userData, logout} = getArgs();
    cookies.set(`${orgSlug}_auth_token`, "token");

    expect(
      await validateToken(cookies, orgSlug, setUserData, userData, logout),
    ).toBe(false);

    expect(errorToast).toHaveBeenCalledWith(
      `${detail} Contact support to restore your account.`,
      {toastId: "main_toast_id"},
    );
    expect(successToast).not.toHaveBeenCalled();
    expect(logout).toHaveBeenCalledWith(cookies, orgSlug);
    expect(setUserData).toHaveBeenCalledWith(initialState.userData);
  });

  it("shows deactivation guidance when token validation returns 401", async () => {
    const detail =
      "Your account was deactivated after repeated failed payments.";
    axios.mockRejectedValueOnce({
      response: {
        status: 401,
        data: {code: "payment_abuse_deactivated", detail},
      },
    });
    const errorToast = jest.spyOn(dependency.toast, "error");
    const {orgSlug, cookies, setUserData, userData, logout} = getArgs();
    cookies.set(`${orgSlug}_auth_token`, "token");

    expect(
      await validateToken(cookies, orgSlug, setUserData, userData, logout),
    ).toBe(false);

    expect(errorToast).toHaveBeenCalledWith(
      `${detail} Contact support to restore your account.`,
      {toastId: "main_toast_id"},
    );
    expect(logout).toHaveBeenCalledWith(cookies, orgSlug);
    expect(setUserData).toHaveBeenCalledWith(initialState.userData);
  });
});
describe("password-toggle tests", () => {
  const Component = React.forwardRef((props, ref) => (
    <>
      <input type="password" ref={ref} />
      <PasswordToggleIcon inputRef={ref} />
    </>
  ));
  const mountComponent = (ref) => mount(<Component ref={ref} />);
  it("should show and hide password", () => {
    const passwordRef = React.createRef();
    const component = mountComponent(passwordRef);
    const toggleDiv = component.find("div");
    expect(passwordRef.current.getAttribute("type")).toEqual("password");
    expect(toggleDiv.instance().children[0].getAttribute("class")).toEqual(
      "eye",
    );
    toggleDiv.simulate("click");
    expect(passwordRef.current.getAttribute("type")).toEqual("text");
    expect(toggleDiv.instance().children[0].getAttribute("class")).toEqual(
      "eye-slash",
    );
  });
  it("should call handleClick", () => {
    const setAttributeMock = jest.fn();
    const getAttributeMock = jest.fn();
    const focusMock = jest.fn();
    const inputRef = {
      current: {
        getAttribute: getAttributeMock,
        setAttribute: setAttributeMock,
        focus: focusMock,
      },
    };
    const wrapper = shallow(<PasswordToggleIcon inputRef={inputRef} />);

    wrapper.instance().handleClick(inputRef, {});
    expect(getAttributeMock).toHaveBeenCalledWith("type");
    expect(setAttributeMock).toHaveBeenCalled();
    expect(setAttributeMock).toHaveBeenCalledWith("type", "password");
    expect(focusMock).toHaveBeenCalled();
  });
  it("should show password for two fields", () => {
    const setAttributeMock = jest.fn();
    const getAttributeMock = jest.fn();
    const focusMock = jest.fn();
    const inputRef = {
      current: {
        getAttribute: getAttributeMock,
        setAttribute: setAttributeMock,
        focus: focusMock,
      },
    };
    const secondInputRef = {
      current: {
        getAttribute: jest.fn(),
        setAttribute: jest.fn(),
        focus: jest.fn(),
      },
    };
    const toggler = jest.fn();
    const wrapper = shallow(
      <PasswordToggleIcon
        inputRef={inputRef}
        secondInputRef={secondInputRef}
        toggler={toggler}
        hidePassword
      />,
    );
    wrapper.instance().handleClick(inputRef, secondInputRef);
    expect(getAttributeMock).toHaveBeenCalledWith("type");
    expect(secondInputRef.current.getAttribute).toHaveBeenCalledWith("type");
    expect(setAttributeMock).toHaveBeenCalledWith("type", "password");
    expect(secondInputRef.current.setAttribute).toHaveBeenCalledWith(
      "type",
      "password",
    );
    expect(focusMock).toHaveBeenCalled();
    expect(secondInputRef.current.focus).not.toHaveBeenCalled();
    getAttributeMock.mockReturnValueOnce("password");
    secondInputRef.current.getAttribute.mockReturnValueOnce("password");
    wrapper.instance().handleClick(inputRef, secondInputRef);
    expect(getAttributeMock).toHaveBeenCalledWith("type");
    expect(secondInputRef.current.getAttribute).toHaveBeenCalledWith("type");
    expect(setAttributeMock).toHaveBeenCalledWith("type", "text");
    expect(secondInputRef.current.setAttribute).toHaveBeenCalledWith(
      "type",
      "text",
    );
    expect(focusMock).toHaveBeenCalled();
    expect(secondInputRef.current.focus).not.toHaveBeenCalled();
    expect(toggler).toHaveBeenCalled();
  });
  it("should show icon", () => {
    const setAttributeMock = jest.fn();
    const getAttributeMock = jest.fn();
    const focusMock = jest.fn();
    const inputRef = {
      current: {
        getAttribute: getAttributeMock,
        setAttribute: setAttributeMock,
        focus: focusMock,
      },
    };
    const secondInputRef = {
      current: {
        getAttribute: jest.fn(),
        setAttribute: jest.fn(),
        focus: jest.fn(),
      },
    };
    const toggler = jest.fn();
    let wrapper = shallow(
      <PasswordToggleIcon
        inputRef={inputRef}
        secondInputRef={secondInputRef}
        toggler={toggler}
        hidePassword
      />,
    );
    expect(
      wrapper.contains(<i className="eye" title="reveal password" />),
    ).toEqual(true);
    wrapper = shallow(
      <PasswordToggleIcon
        inputRef={inputRef}
        secondInputRef={secondInputRef}
        toggler={toggler}
        hidePassword={false}
      />,
    );
    expect(
      wrapper.contains(<i className="eye-slash" title="hide password" />),
    ).toEqual(true);
    wrapper.instance().handleClick(inputRef, secondInputRef);
    expect(toggler).toHaveBeenCalled();
  });
});
describe("submit-on-enter tests", () => {
  document.body.innerHTML = `<form id="formID">
    <input type="email">
    <input type="submit">
    </form>`;
  const event = {keyCode: 13};
  it("should call handleSubmit", () => {
    const spyFn = jest.fn();
    const instance = {handleSubmit: spyFn};
    submitOnEnter(event, instance, "formID");
    expect(spyFn).toHaveBeenCalled();
  });
  it("should call getElementById", () => {
    const spyFn = jest.fn();
    spyFn.mockReturnValueOnce({reportValidity: () => {}});
    const instance = {handleSubmit: () => {}};
    document.getElementById = spyFn;
    submitOnEnter(event, instance, "formID");
    expect(spyFn).toHaveBeenCalledWith("formID");
  });
  it("should not call anything if enter is not pressed", () => {
    event.keyCode = 18;
    const spyFn = jest.fn();
    const instance = {handleSubmit: spyFn};
    submitOnEnter(event, instance, "formID");
    expect(spyFn.mock.calls.length).toBe(0);
  });
});
describe("handleSession tests", () => {
  const orgSlug = "default";
  const token = "token";
  it("should clear auth_token cookie if sessionKey is present", () => {
    const spyFn = jest.fn();
    const cookies = {
      remove: spyFn,
    };
    sessionStorage.setItem(`${orgSlug}_auth_token`, token);
    handleSession(orgSlug, token, cookies);
    expect(spyFn).toHaveBeenCalledWith(`${orgSlug}_auth_token`, {path: "/"});
  });
});
describe("sort organizations tests", () => {
  it("should sort organization with compareFunc", () => {
    const organizations = [{slug: "mobile"}, {slug: "default"}];
    expect(sortOrganizations(organizations)).toEqual([
      {slug: "default"},
      {slug: "mobile"},
    ]);
  });
});
describe("log-error tests", () => {
  let consoleLog;
  let consoleError;
  beforeEach(() => {
    consoleError = jest.spyOn(global.console, "error").mockImplementation();
    consoleLog = jest.spyOn(global.console, "log").mockImplementation();
  });
  afterEach(() => {
    jest.clearAllMocks();
  });
  it("should log on executing logError", () => {
    logError("normal log");
    expect(consoleLog).toHaveBeenCalledWith("normal log");
    expect(consoleError.mock.calls.length).toEqual(0);
  });
  it("should log error on executing logError with error response", () => {
    logError(
      {response: {status: "400", statusText: "Bad request"}},
      "Invalid Credentials",
    );
    expect(consoleError).toHaveBeenCalledWith(
      "Status",
      "400",
      "Bad request",
      ":",
      "Invalid Credentials",
    );
    expect(consoleLog.mock.calls.length).toEqual(0);
  });
});
describe("needs-verify tests", () => {
  let settings;
  let userData;
  beforeEach(() => {
    settings = {mobile_phone_verification: true, subscriptions: true};
    userData = {is_active: true, is_verified: false};
  });
  it("should return false if method is none", () => {
    expect(needsVerify("", {}, {})).toBe(false);
  });
  it("should return false if user is verified but not active", () => {
    expect(needsVerify("", {is_active: false, is_verified: true}, {})).toBe(
      false,
    );
  });
  it("should return true or false for mobile_phone method", () => {
    const method = "mobile_phone";
    userData.method = method;
    expect(needsVerify(method, userData, settings)).toBe(true);
    userData.is_verified = true;
    expect(needsVerify(method, userData, settings)).toBe(false);
  });
  it("should return true or false for bank_card method", () => {
    const method = "bank_card";
    userData.method = method;
    expect(needsVerify(method, userData, settings)).toBe(false);
    userData.payment_url = "https://payment/";
    expect(needsVerify(method, userData, settings)).toBe(true);
  });
});
describe("loader tests", () => {
  it("should default to .loader-container.full", () => {
    const wrapper = shallow(loader({}));
    expect(
      wrapper.contains(
        <div className="loader-container full">
          <div className="loader" />
        </div>,
      ),
    ).toBe(true);
  });
  it("should show .loader-container.full", () => {
    const wrapper = shallow(loader({full: true}));
    expect(
      wrapper.contains(
        <div className="loader-container full">
          <div className="loader" />
        </div>,
      ),
    ).toBe(true);
  });
  it("should show .loader-container", () => {
    const wrapper = shallow(loader({full: false}));
    expect(
      wrapper.contains(
        <div className="loader-container">
          <div className="loader" />
        </div>,
      ),
    ).toBe(true);
  });
});
describe("handle-change tests", () => {
  const event = {
    target: {
      name: "email",
      value: "openwisp@openwisp.org",
    },
  };
  const instance = {
    setState: jest.fn(),
    state: {
      errors: [],
    },
  };
  it("should execute handleChange normally", () => {
    handleChange(event, instance);
    expect(instance.setState).toHaveBeenCalledWith({
      email: "openwisp@openwisp.org",
      username: "openwisp",
    });
  });
  it("should delete errors on correct value", () => {
    instance.state.errors.email = "Invalid Email";
    instance.state.errors.nonField = "Email existw";
    handleChange(event, instance);
    expect(instance.state.errors).toEqual([]);
  });
  it("should redirecToPayment", () => {
    const historyMock = createMemoryHistory();
    const navigate = jest.fn();
    const wrapper = shallow(
      <Router
        history={historyMock}
        future={{v7_startTransition: true, v7_relativeSplatPath: true}}
      >
        <button
          type="submit"
          onClick={() => redirectToPayment("default", navigate)}
        >
          Test
        </button>
      </Router>,
    );
    wrapper.find("button").simulate("click", {});
    expect(navigate).toHaveBeenCalled();
  });

  it("routes an unselected payment to gateway selection", () => {
    const navigate = jest.fn();
    redirectToPayment(
      "default",
      navigate,
      {
        payment_id: "payment-id",
        payment_requires_internet: null,
        payment_url: "https://payments.example/select",
      },
      {payment_requires_internet: true},
    );
    expect(navigate).toHaveBeenCalledWith("/default/payment/gateway");
  });
});
describe("storage tests", () => {
  it("should store, get and clear data in window.localStorage", () => {
    localStorage.setItem("organization", "openwisp");
    expect(localStorage.getItem("organization")).toEqual("openwisp");
    localStorage.removeItem("organization");
    expect(localStorage.getItem("organization")).toEqual(null);
    localStorage.setItem("organization", "openwisp");
    localStorage.clear();
    expect(localStorage.getItem("organization")).toEqual(null);
  });
  it("should store, get and clear data in Storage mock", () => {
    const storageMock = storageFallback(null);
    storageMock.setItem("organization", "openwisp");
    expect(storageMock.getItem("organization")).toEqual("openwisp");
    storageMock.removeItem("organization");
    expect(storageMock.getItem("organization")).toEqual(undefined);
    storageMock.setItem("organization", "openwisp");
    storageMock.clear();
    expect(storageMock.getItem("organization")).toEqual(undefined);
  });
});
describe("synced-storage tests", () => {
  afterEach(() => {
    localStorage.clear();
    new Cookies().remove("test_key", {path: "/"});
  });

  it("storeValue should do nothing if sync auth is disabled", () => {
    const cookies = new Cookies();
    storeValue(false, "test_key", "true", cookies);
    expect(cookies.get("test_key")).toBeUndefined();
    expect(localStorage.getItem("test_key")).toEqual(null);
  });

  it("storeValue should persist to cookies and localStorage if sync auth is enabled", () => {
    const cookies = new Cookies();
    storeValue(true, "test_key", "true", cookies);
    expect(cookies.get("test_key")).toEqual(true);
    expect(localStorage.getItem("test_key")).toEqual("true");
  });

  it("resolveStoredValue should return the fallback if sync auth is disabled", () => {
    const cookies = new Cookies();
    cookies.set("test_key", "true", {path: "/", maxAge: 60});
    expect(resolveStoredValue(false, "test_key", "fallback", cookies)).toEqual(
      "fallback",
    );
  });

  it("resolveStoredValue should read from cookies and clear localStorage", () => {
    const cookies = new Cookies();
    cookies.set("test_key", "true", {path: "/", maxAge: 60});
    localStorage.setItem("test_key", "true");
    expect(resolveStoredValue(true, "test_key", undefined, cookies)).toEqual(
      true,
    );
    expect(localStorage.getItem("test_key")).toEqual(null);
  });

  it("resolveStoredValue should fall back to localStorage if cookies are unavailable", () => {
    const cookies = new Cookies();
    localStorage.setItem("test_key", "true");
    expect(resolveStoredValue(true, "test_key", undefined, cookies)).toEqual(
      true,
    );
    expect(localStorage.getItem("test_key")).toEqual(null);
  });

  it("resolveStoredValue should return the fallback if nothing is stored", () => {
    const cookies = new Cookies();
    expect(resolveStoredValue(true, "test_key", "fallback", cookies)).toEqual(
      "fallback",
    );
  });

  it("clearStoredValue should remove the value from cookies and localStorage", () => {
    const cookies = new Cookies();
    cookies.set("test_key", "true", {path: "/", maxAge: 60});
    localStorage.setItem("test_key", "true");
    clearStoredValue("test_key", cookies);
    expect(cookies.get("test_key")).toBeUndefined();
    expect(localStorage.getItem("test_key")).toEqual(null);
  });

  it("clearCaptivePortalFlags should remove all captive portal flags", () => {
    const cookies = new Cookies();
    const flags = [
      "mustLogin",
      "mustLogout",
      "logoutFormSubmitted",
      "repeatLogin",
      "captivePortalLogoutOnly",
      "proceedToPayment",
    ];
    flags.forEach((flag) => {
      cookies.set(`default_${flag}`, "true", {path: "/"});
      localStorage.setItem(`default_${flag}`, "true");
    });
    clearCaptivePortalFlags("default", cookies);
    flags.forEach((flag) => {
      expect(cookies.get(`default_${flag}`)).toBeUndefined();
      expect(localStorage.getItem(`default_${flag}`)).toEqual(null);
    });
  });
});
describe("getPaymentStatusRedirectUrl tests", () => {
  afterEach(() => {
    jest.clearAllMocks();
    jest.resetAllMocks();
    jest.restoreAllMocks();
  });

  const getArgs = () => ({
    orgSlug: "default",
    paymentId: "payment-id",
    tokenInfo: {
      type: "Bearer",
      cookies: {
        get: jest.fn(),
        remove: jest.fn(),
      },
    },
    setUserData: jest.fn(),
    userData: {payment_url: "http://localhost:1234"},
  });
  it("offers a status recheck rather than a retry while payment is waiting", async () => {
    const {orgSlug, paymentId, tokenInfo, setUserData, userData} = getArgs();
    axios.mockImplementationOnce(() =>
      Promise.resolve({
        status: 200,
        statusText: "OK",
        data: {
          status: "waiting",
        },
      }),
    );
    const result = await getPaymentStatusRedirectUrl(
      orgSlug,
      paymentId,
      tokenInfo,
      setUserData,
      userData,
    );
    expect(result).toBe(`/${orgSlug}/payment/processing`);
    expect(setUserData).not.toHaveBeenCalled();
  });
  it("should return processing URL while the payment is being fulfilled", async () => {
    const {orgSlug, paymentId, tokenInfo, setUserData, userData} = getArgs();
    axios.mockResolvedValueOnce({
      status: 200,
      data: {status: "processing"},
    });

    const result = await getPaymentStatusRedirectUrl(
      orgSlug,
      paymentId,
      tokenInfo,
      setUserData,
      userData,
    );

    expect(result).toBe(`/${orgSlug}/payment/processing`);
    expect(setUserData).not.toHaveBeenCalled();
  });

  it("treats a successful reconciliation response as a terminal receipt", async () => {
    const {orgSlug, paymentId, tokenInfo, setUserData, userData} = getArgs();
    axios.mockResolvedValueOnce({
      status: 200,
      data: {
        status: "success",
        payment_id: paymentId,
        reconciliation_required: true,
      },
    });

    const result = await getPaymentStatusRedirectUrl(
      orgSlug,
      paymentId,
      tokenInfo,
      setUserData,
      userData,
    );

    expect(result).toBe(`/${orgSlug}/payment/success`);
    expect(setUserData).toHaveBeenCalledWith(
      expect.objectContaining({
        payment_outcome: {
          status: "success",
          payment_id: paymentId,
          reconciliation_required: true,
        },
        payment_url: null,
      }),
    );
  });

  it("preserves deactivation errors from payment-status lookup", async () => {
    const {orgSlug, paymentId, tokenInfo, setUserData, userData} = getArgs();
    const error = {
      response: {
        status: 401,
        data: {
          code: "payment_abuse_deactivated",
          detail: "Your account was deactivated.",
        },
      },
    };
    axios.mockRejectedValueOnce(error);

    await expect(
      getPaymentStatusRedirectUrl(
        orgSlug,
        paymentId,
        tokenInfo,
        setUserData,
        userData,
      ),
    ).rejects.toBe(error);
    expect(setUserData).not.toHaveBeenCalled();
  });

  it("preserves a generic 401 for sign-in recovery", async () => {
    const {orgSlug, paymentId, tokenInfo, setUserData, userData} = getArgs();
    const error = {
      response: {
        status: 401,
        data: {detail: "Authentication credentials were not provided."},
      },
    };
    axios.mockRejectedValueOnce(error);

    await expect(
      getPaymentStatusRedirectUrl(
        orgSlug,
        paymentId,
        tokenInfo,
        setUserData,
        userData,
      ),
    ).rejects.toBe(error);
    expect(setUserData).not.toHaveBeenCalled();
  });

  it("should return success URL if payment status is success", async () => {
    const {orgSlug, paymentId, tokenInfo, setUserData, userData} = getArgs();
    const infoToast = jest.spyOn(dependency.toast, "info");
    axios.mockImplementationOnce(() =>
      Promise.resolve({
        status: 200,
        statusText: "OK",
        data: {
          status: "success",
          message: "Payment succeeded",
        },
      }),
    );
    const result = await getPaymentStatusRedirectUrl(
      orgSlug,
      paymentId,
      tokenInfo,
      setUserData,
      userData,
    );
    expect(result).toBe(`/${orgSlug}/payment/success`);
    expect(setUserData).toHaveBeenCalledTimes(1);
    expect(setUserData).toHaveBeenCalledWith({
      payment_outcome: {
        status: "success",
        message: "Payment succeeded",
        payment_id: paymentId,
      },
      payment_url: null,
      radius_user_token: undefined,
    });
    expect(infoToast).toHaveBeenCalledTimes(1);
    expect(infoToast).toHaveBeenCalledWith("Payment succeeded");
  });
  it("should return failure URL if payment status is failed", async () => {
    const {orgSlug, paymentId, tokenInfo, setUserData, userData} = getArgs();
    const errorToast = jest.spyOn(dependency.toast, "error");
    axios.mockImplementationOnce(() =>
      Promise.resolve({
        status: 200,
        statusText: "OK",
        data: {
          status: "failed",
          message: "Payment failed",
        },
      }),
    );
    const result = await getPaymentStatusRedirectUrl(
      orgSlug,
      paymentId,
      tokenInfo,
      setUserData,
      userData,
    );
    expect(result).toBe(`/${orgSlug}/payment/failed`);
    expect(setUserData).toHaveBeenCalledTimes(1);
    expect(setUserData).toHaveBeenCalledWith({
      payment_url: null,
      payment_outcome: {
        status: "failed",
        message: "Payment failed",
        payment_id: paymentId,
      },
    });
    expect(errorToast).toHaveBeenCalledTimes(1);
    expect(errorToast).toHaveBeenCalledWith("Payment failed");
  });
  it("should return cancellation URL if payment was cancelled", async () => {
    const {orgSlug, paymentId, tokenInfo, setUserData, userData} = getArgs();
    axios.mockImplementationOnce(() =>
      Promise.resolve({
        status: 200,
        statusText: "OK",
        data: {
          status: "failed",
          reason: "cancelled",
        },
      }),
    );
    const result = await getPaymentStatusRedirectUrl(
      orgSlug,
      paymentId,
      tokenInfo,
      setUserData,
      userData,
    );
    expect(result).toBe(`/${orgSlug}/payment/cancelled`);
    expect(setUserData).toHaveBeenCalledWith({
      payment_url: null,
      payment_outcome: {
        status: "failed",
        reason: "cancelled",
        payment_id: paymentId,
      },
    });
  });
  it("keeps the payment outcome uncertain when the status request fails", async () => {
    const {orgSlug, paymentId, tokenInfo, setUserData, userData} = getArgs();
    const consoleLog = jest.spyOn(global.console, "log").mockImplementation();
    const errorMethod = jest.spyOn(dependency.toast, "error");
    const response = {
      status: 500,
    };
    axios.mockImplementationOnce(() => Promise.reject(response));
    const result = await getPaymentStatusRedirectUrl(
      orgSlug,
      paymentId,
      tokenInfo,
      setUserData,
      userData,
    );
    expect(result).toBe("/default/payment/processing");
    expect(setUserData).not.toHaveBeenCalled();
    expect(errorMethod).toHaveBeenCalledTimes(1);
    expect(errorMethod).toHaveBeenCalledWith("Error occurred!");
    expect(consoleLog).toHaveBeenCalledTimes(1);
    expect(consoleLog).toHaveBeenCalledWith(response);
  });
  it("keeps the payment outcome uncertain when the status response is unavailable", async () => {
    const {orgSlug, paymentId, tokenInfo, setUserData, userData} = getArgs();
    const consoleLog = jest.spyOn(global.console, "log").mockImplementation();
    const errorMethod = jest.spyOn(dependency.toast, "error");
    const response = {
      status: 404,
    };
    axios.mockImplementationOnce(() => Promise.resolve(response));
    const result = await getPaymentStatusRedirectUrl(
      orgSlug,
      paymentId,
      tokenInfo,
      setUserData,
      userData,
    );
    expect(result).toBe("/default/payment/processing");
    expect(setUserData).not.toHaveBeenCalled();
    expect(errorMethod).toHaveBeenCalledTimes(1);
    expect(errorMethod).toHaveBeenCalledWith("Error occurred!");
    expect(consoleLog).toHaveBeenCalledTimes(1);
    expect(consoleLog).toHaveBeenCalledWith(response);
  });
});
describe("update-registration-method", () => {
  afterEach(() => {
    jest.clearAllMocks();
    jest.restoreAllMocks();
  });

  it("posts the selected registration method and returns response data", async () => {
    axios.mockResolvedValueOnce({
      data: {method: "mobile_phone"},
    });

    const response = await updateRegistrationMethod(
      "default",
      "mobile_phone",
      "test-token",
      "en",
    );

    expect(axios).toHaveBeenCalledWith({
      method: "post",
      headers: {
        "content-type": "application/json",
        "accept-language": "en,en-US,en",
        Authorization: "Bearer test-token",
      },
      url: "/api/v1/default/account/registration-method/",
      data: {method: "mobile_phone"},
    });
    expect(response).toEqual({method: "mobile_phone"});
  });

  it("supports empty registration methods", async () => {
    axios.mockResolvedValueOnce({
      data: {method: ""},
    });

    await updateRegistrationMethod("default", "", "test-token", "en");

    expect(axios).toHaveBeenCalledWith(
      expect.objectContaining({
        data: {method: ""},
      }),
    );
  });

  it("propagates request failures", async () => {
    const error = new Error("request failed");
    axios.mockRejectedValueOnce(error);

    await expect(
      updateRegistrationMethod("default", "bank_card", "test-token", "en"),
    ).rejects.toBe(error);
  });
});
describe("get-plans", () => {
  afterEach(() => {
    jest.clearAllMocks();
    jest.restoreAllMocks();
  });

  it("fetches plans and passes response data to the success callback", async () => {
    const successCallback = jest.fn();
    const failureCallback = jest.fn();
    axios.mockResolvedValueOnce({
      data: [{id: "free-plan"}],
    });

    await getPlans("default", "en", successCallback, failureCallback);
    await Promise.resolve();

    expect(axios).toHaveBeenCalledWith({
      method: "get",
      headers: {
        "content-type": "application/x-www-form-urlencoded",
        "accept-language": "en,en-US,en",
      },
      url: "/api/v1/default/plan/",
      data: {},
    });
    expect(successCallback).toHaveBeenCalledWith([{id: "free-plan"}]);
    expect(failureCallback).not.toHaveBeenCalled();
  });

  it("shows an error toast, logs the error and calls failure callback", async () => {
    const successCallback = jest.fn();
    const failureCallback = jest.fn();
    const consoleLog = jest.spyOn(global.console, "log").mockImplementation();
    const errorToast = jest
      .spyOn(dependency.toast, "error")
      .mockImplementation(() => {});
    const error = new Error("network error");
    axios.mockRejectedValueOnce(error);

    await getPlans("default", "en", successCallback, failureCallback);
    await Promise.resolve();

    expect(errorToast).toHaveBeenCalledWith(t`ERR_OCCUR`);
    expect(consoleLog).toHaveBeenCalledWith(error);
    expect(failureCallback).toHaveBeenCalledTimes(1);
    expect(successCallback).not.toHaveBeenCalled();
  });

  it("handles failures without a failure callback", async () => {
    const successCallback = jest.fn();
    const consoleLog = jest.spyOn(global.console, "log").mockImplementation();
    const errorToast = jest
      .spyOn(dependency.toast, "error")
      .mockImplementation(() => {});
    const error = new Error("network error");
    axios.mockRejectedValueOnce(error);

    await getPlans("default", "en", successCallback);
    await Promise.resolve();

    expect(errorToast).toHaveBeenCalledWith(t`ERR_OCCUR`);
    expect(consoleLog).toHaveBeenCalledWith(error);
    expect(successCallback).not.toHaveBeenCalled();
  });

  it("ignores a stale successful plan response", async () => {
    const successCallback = jest.fn();
    const failureCallback = jest.fn();
    const isCurrent = jest.fn(() => false);
    axios.mockResolvedValueOnce({data: [{id: "stale-plan"}]});

    await getPlans(
      "default",
      "en",
      successCallback,
      failureCallback,
      isCurrent,
    );
    await Promise.resolve();

    expect(isCurrent).toHaveBeenCalled();
    expect(successCallback).not.toHaveBeenCalled();
    expect(failureCallback).not.toHaveBeenCalled();
  });

  it("suppresses toast and logging for a stale plan request error", async () => {
    const successCallback = jest.fn();
    const failureCallback = jest.fn();
    const isCurrent = jest.fn(() => false);
    const consoleLog = jest.spyOn(global.console, "log").mockImplementation();
    const errorToast = jest
      .spyOn(dependency.toast, "error")
      .mockImplementation(() => {});
    axios.mockRejectedValueOnce(new Error("stale network error"));

    await getPlans(
      "default",
      "en",
      successCallback,
      failureCallback,
      isCurrent,
    );
    await Promise.resolve();

    expect(isCurrent).toHaveBeenCalled();
    expect(errorToast).not.toHaveBeenCalled();
    expect(consoleLog).not.toHaveBeenCalled();
    expect(failureCallback).not.toHaveBeenCalled();
    expect(successCallback).not.toHaveBeenCalled();
  });
});
describe("withRouteProps test", () => {
  it("should add route props to component", () => {
    const Component = () => React.Component;
    const origWrapper = shallow(<Component />);
    expect(origWrapper.props()).toEqual({});
    const ComponentWithRouteProps = withRouteProps(Component);
    const wrapper = shallow(<ComponentWithRouteProps props={{extra: true}} />);
    expect(wrapper.props()).toEqual({
      location: {pathname: "/path"},
      navigate: expect.any(Function),
      params: {},
      props: {extra: true},
    });
  });
});
describe("upgrade-plan", () => {
  it("makes POST request with correct URL, headers and body", async () => {
    const mockResponse = {payment_url: "/default/payment/success"};
    axios.mockResolvedValueOnce({data: mockResponse});
    const result = await upgradePlan("default", "premium", "test-token", "en");
    expect(axios).toHaveBeenCalledWith(
      expect.objectContaining({
        method: "post",
        headers: expect.objectContaining({
          "content-type": "application/json",
          Authorization: "Bearer test-token",
        }),
        url: upgradePlanApiUrl.replace("{orgSlug}", "default"),
        data: {plan_pricing: "premium"},
      }),
    );
    expect(result).toBe(mockResponse);
  });

  it("rejects on request failure", async () => {
    const error = new Error("request failed");
    axios.mockRejectedValueOnce(error);
    await expect(
      upgradePlan("default", "premium", "test-token", "en"),
    ).rejects.toBe(error);
  });
});

describe("cancel-upgrade-plan", () => {
  it("makes POST request with correct URL and headers", async () => {
    const mockResponse = {in_upgrade: false, payment_url: null};
    axios.mockResolvedValueOnce({data: mockResponse});
    const result = await cancelUpgradePlan("default", "test-token", "en");
    expect(axios).toHaveBeenCalledWith(
      expect.objectContaining({
        method: "post",
        headers: expect.objectContaining({
          "content-type": "application/json",
          Authorization: "Bearer test-token",
        }),
        url: cancelUpgradePlanApiUrl.replace("{orgSlug}", "default"),
      }),
    );
    expect(result).toBe(mockResponse);
  });

  it("rejects on request failure", async () => {
    const error = new Error("request failed");
    axios.mockRejectedValueOnce(error);
    await expect(cancelUpgradePlan("default", "test-token", "en")).rejects.toBe(
      error,
    );
  });
});
