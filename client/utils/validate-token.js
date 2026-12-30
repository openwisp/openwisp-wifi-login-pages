import qs from "qs";
import axios from "axios";
import {t} from "ttag";
import {toast} from "react-toastify";
import {validateApiUrl, mainToastId} from "../constants";
import handleSession from "./session";
import logError from "./log-error";
import handleLogout from "./handle-logout";
import getErrorText from "./get-error-text";
import getLanguageHeaders from "./get-language-headers";
import {initialState} from "../reducers/organization";
import {readPaymentReturnContext, restorePaymentReturnContext} from "./payment";
import {sessionStorage} from "./storage";

export const handlePaymentStatusUnauthorized = (
  cookies,
  orgSlug,
  logout,
  setUserData,
) => {
  const returnContext = readPaymentReturnContext(orgSlug);
  logout(cookies, orgSlug);
  restorePaymentReturnContext(returnContext, orgSlug);
  setUserData(initialState.userData);
};

export const handlePaymentAbuseDeactivated = (
  data,
  cookies,
  orgSlug,
  logout,
  setUserData,
) => {
  const detail =
    data.detail ||
    t`Your account has been deactivated after repeated unsuccessful payments.`;
  toast.error(`${detail} ${t`Contact support to restore your account.`}`, {
    toastId: mainToastId,
  });
  handlePaymentStatusUnauthorized(cookies, orgSlug, logout, setUserData);
};

const validateToken = async (
  cookies,
  orgSlug,
  setUserData,
  userData,
  logout,
  language,
  isCurrent,
  getCurrentUserData,
  updateCurrentUserData,
) => {
  const isContextCurrent = isCurrent || (() => true);
  const getCurrentUser = getCurrentUserData || (() => userData);
  const url = validateApiUrl(orgSlug);
  const authToken =
    sessionStorage.getItem(`${orgSlug}_auth_token`) ||
    userData.auth_token ||
    cookies.get(`${orgSlug}_auth_token`);
  const {token, session} = handleSession(orgSlug, authToken, cookies);
  // calling validate token API only if userData.radius_user_token is undefined
  // or payment_url of user is undefined
  if (
    userData &&
    ((token &&
      (userData.radius_user_token === undefined ||
        userData.password_expired === true)) ||
      (userData.method === "bank_card" &&
        userData.is_verified !== true &&
        !userData.payment_url) ||
      (userData.in_upgrade === true && !userData.payment_url))
  ) {
    try {
      const response = await axios({
        method: "post",
        headers: {
          "content-type": "application/x-www-form-urlencoded",
          "accept-language": getLanguageHeaders(language),
        },
        url,
        data: qs.stringify({
          token,
          session,
        }),
      });
      // A delayed refresh must not affect a newer organization or user session.
      if (!isContextCurrent()) {
        return false;
      }
      if (response.data.response_code !== "AUTH_TOKEN_VALIDATION_SUCCESSFUL") {
        handleLogout(logout, cookies, orgSlug, setUserData, userData);
        logError(
          response,
          '"response_code" !== "AUTH_TOKEN_VALIDATION_SUCCESSFUL"',
        );
        return false;
      }
      if (setUserData(response.data) === null) {
        return false;
      }
      return true;
    } catch (error) {
      if (!isContextCurrent()) {
        return false;
      }
      if (error.response?.status === 401) {
        const currentUserData = getCurrentUser() || {};
        const sessionToken = sessionStorage.getItem(`${orgSlug}_auth_token`);
        const currentToken =
          sessionToken ||
          currentUserData.auth_token ||
          cookies.get(`${orgSlug}_auth_token`);
        // A late 401 for a replaced token must not log out its current owner.
        if (currentToken !== token) {
          return false;
        }
      }
      if (error.response?.data?.code === "payment_abuse_deactivated") {
        handlePaymentAbuseDeactivated(
          error.response.data,
          cookies,
          orgSlug,
          logout,
          setUserData,
        );
        return false;
      }
      if (error.response && error.response.status === 403) {
        const {data} = error.response;
        if (
          data.code === "payment_blocked" &&
          userData.is_verified &&
          updateCurrentUserData
        ) {
          const updatedUserData = updateCurrentUserData((currentUserData) => ({
            ...currentUserData,
            ...data,
            payment_blocked: true,
            payment_url: null,
            proceedToPayment: false,
          }));
          if (!updatedUserData) {
            return false;
          }
          toast.error(getErrorText(error, t`ERR_OCCUR`), {
            toastId: mainToastId,
          });
          return true;
        }
        toast.error(getErrorText(error, t`ERR_OCCUR`), {
          toastId: mainToastId,
        });
        if (data.code === "payment_blocked" && userData.is_verified) {
          setUserData({
            ...userData,
            ...data,
            payment_blocked: true,
            payment_url: null,
            proceedToPayment: false,
          });
          return true;
        }
        if (
          [
            "registration_payment_limit",
            "registration_order_limit",
            "registration_payment_unavailable",
            "payment_blocked",
          ].includes(data.code)
        ) {
          logout(cookies, orgSlug);
          setUserData(initialState.userData);
          return false;
        }
        // Instead of redirecting to status page, it will logout the user.
        handleLogout(
          logout,
          cookies,
          orgSlug,
          setUserData,
          {...userData, is_active: false},
          true,
        );
      } else {
        logError(error, t`ERR_OCCUR`);
        handleLogout(logout, cookies, orgSlug, setUserData, userData);
      }
      return false;
    }
  }
  // returns true if user data exists and skips calling the API
  else if (token && userData && Object.keys(userData).length > 0) {
    return true;
  }
  // returns false if token is invalid or user data is empty
  else {
    handleLogout(logout, cookies, orgSlug, setUserData, userData);
    return false;
  }
};

export default validateToken;
