/* eslint-disable camelcase */
/* eslint jsx-a11y/label-has-associated-control: 0 */
import "./index.css";
import "react-circular-progressbar/dist/styles.css";
import "react-toastify/dist/ReactToastify.css";
import axios from "axios";
import PropTypes from "prop-types";
import React from "react";
import {CircularProgressbarWithChildren} from "react-circular-progressbar";
import {Cookies} from "react-cookie";
import {Link} from "react-router-dom";
import {toast} from "react-toastify";
import InfinteScroll from "react-infinite-scroll-component";
import {t, gettext} from "ttag";
import {filesize} from "filesize";

import {
  getUserRadiusSessionsUrl,
  getUserRadiusUsageUrl,
  mainToastId,
} from "../../constants";
import LoadingContext from "../../utils/loading-context";
import getText from "../../utils/get-text";
import getErrorText from "../../utils/get-error-text";
import logError from "../../utils/log-error";
import Contact from "../contact-box";
import shouldLinkBeShown from "../../utils/should-link-be-shown";
import validateToken from "../../utils/validate-token";
import {
  readContinuation,
  takeContinuation,
  clearContinuation,
  isRoute,
} from "../../utils/continuation";
import routes from "../../constants/routes";
import needsVerify from "../../utils/needs-verify";
import Loader from "../../utils/loader";
import {initialState} from "../../reducers/organization";
import Logout from "../organization-wrapper/lazy-logout";
import InfoModal from "../../utils/modal";
import {localStorage, sessionStorage} from "../../utils/storage";
import {userPendingVerification} from "../../utils/pending-verification";
import handleSession from "../../utils/session";
import getPlanSelection from "../../utils/get-plan-selection";
import getPlans from "../../utils/get-plans";
import {getPaymentRoute, requiresInternet} from "../../utils/payment";
import upgradePlan from "../../utils/upgrade-plan";
import isPendingUserExpired from "../../utils/pending-user";
import {
  storeValue,
  resolveStoredValue,
  clearStoredValue,
} from "../../utils/synced-storage";

const formatUsageTime = (seconds) => {
  const days = Math.floor(seconds / 86400);
  const hours = Math.floor((seconds % 86400) / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const parts = [];
  if (days > 0) {
    parts.push(`${days}${t`TIME_DAY_ABBR`}`);
  }
  if (hours > 0) {
    parts.push(`${hours}${t`TIME_HOUR_ABBR`}`);
  }
  if (minutes > 0) {
    parts.push(`${minutes}${t`TIME_MINUTE_ABBR`}`);
  }
  return parts.length ? parts.join("\u00a0") : t`TIME_LESS_THAN_MINUTE`;
};

// Keep a formatted value and its unit on the same line.
const formatUsageBytes = (bytes) =>
  filesize(bytes, {round: 2}).replace(/ /g, "\u00a0");

const getUsageNumber = (value) => {
  if (
    value === null ||
    value === undefined ||
    (typeof value === "string" && value.trim() === "") ||
    typeof value === "boolean"
  ) {
    return null;
  }
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
};

function getDynamicTranslation(message) {
  /* disable ttag */
  return gettext(message);
  /* enable ttag */
}

export default class Status extends React.Component {
  constructor(props) {
    super(props);
    this.loginIframeRef = React.createRef();
    this.loginFormRef = React.createRef();
    this.logoutIframeRef = React.createRef();
    this.logoutFormRef = React.createRef();
    this.state = {
      username: "",
      password: "",
      activeSessions: [],
      pastSessions: [],
      sessionsToLogout: [],
      loggedOut: false,
      userInfo: {},
      currentPage: 1,
      hasMoreSessions: false,
      screenWidth: window.innerWidth,
      loadSpinner: true,
      showUsageOverview: true,
      radiusUsageSpinner: true,
      modalActive: false,
      rememberMe: false,
      userChecks: [],
      userPlan: {},
      upgradePlanModalActive: false,
      upgradePlans: [],
      warningMessage: null,
      showUpgradeBtn: true,
    };
    this.repeatLogin = false;
    this.pendingUser = null;
    this.captivePortalLogoutOnly = false;
    this.isComponentMounted = true;
    this.getUserRadiusSessions = this.getUserRadiusSessions.bind(this);
    this.getUserRadiusUsage = this.getUserRadiusUsage.bind(this);
    this.getPlansSuccessCallback = this.getPlansSuccessCallback.bind(this);
    this.upgradeUserPlan = this.upgradeUserPlan.bind(this);
    this.handleSessionLogout = this.handleSessionLogout.bind(this);
    this.fetchMoreSessions = this.fetchMoreSessions.bind(this);
    this.updateScreenWidth = this.updateScreenWidth.bind(this);
    this.updateSpinner = this.updateSpinner.bind(this);
  }

  /**
   * Safely sets state only if component is still mounted.
   * Prevents "setState on unmounted component" warnings.
   */
  setStateSafe(state, callback) {
    if (this.isComponentMounted) {
      this.setState(state, callback);
    }
  }

  async componentDidMount() {
    const {setTitle, orgName} = this.props;
    setTitle(t`STATUS_TITL`, orgName);
    this.setState({
      rememberMe: localStorage.getItem("rememberMe") === "true",
    });
    Logout.preload();

    // to prevent recursive call in case redirect url is status page
    if (window.top === window.self) {
      await this.initStatus();
    }
  }

  initStatus = async (overrideUserData) => {
    const {
      cookies,
      orgSlug,
      settings,
      setUserData,
      logout,
      language,
      navigate,
      captivePortalSyncAuth,
      captivePortalLoginForm,
      userData: propUserData,
    } = this.props;
    const {setLoading} = this.context;
    let userData = overrideUserData || propUserData;

    try {
      const {location} = this.props;
      const searchParams = new URLSearchParams(location.search);
      const macaddr =
        captivePortalLoginForm &&
        searchParams.get(captivePortalLoginForm.macaddr_param_name);

      window.addEventListener("message", this.handlePostMessage);
      window.postMessage({type: "owlp-ready"}, window.location.origin);

      if (macaddr) {
        cookies.set(`${orgSlug}_macaddr`, macaddr, {path: "/"});
      } else {
        cookies.remove(`${orgSlug}_macaddr`, {path: "/"});
      }
    } catch {
      //
    }

    const pendingUserKey = `${orgSlug}_pending_user`;
    const pendingFromStorage = localStorage.getItem(pendingUserKey);
    if (!this.pendingUser) {
      if (userData && userData.pendingUser) {
        if (!isPendingUserExpired(userData.pendingUser)) {
          this.pendingUser = userData.pendingUser;
        }
      } else if (pendingFromStorage) {
        try {
          const parsed = JSON.parse(pendingFromStorage);
          if (isPendingUserExpired(parsed)) {
            localStorage.removeItem(pendingUserKey);
          } else {
            this.pendingUser = parsed;
          }
        } catch {
          localStorage.removeItem(pendingUserKey);
          /* eslint-disable-next-line no-console */
          console.warn("Failed to parse pending user from storage");
        }
      }
    }

    setLoading(true);
    let validatedUserData = null;
    const captureSetUserData = (data) => {
      validatedUserData = data;
      setUserData(data);
    };
    const logoutWithPendingUser = (...args) => {
      if (this.pendingUser && !isPendingUserExpired(this.pendingUser)) {
        const expiresAt = this.pendingUser.expiresAt || Date.now() + 60000;
        localStorage.setItem(
          pendingUserKey,
          JSON.stringify({
            ...this.pendingUser,
            readyAt: Date.now(),
            expiresAt,
          }),
        );
      }
      return logout(...args);
    };
    const isValid = await validateToken(
      cookies,
      orgSlug,
      captureSetUserData,
      userData,
      logoutWithPendingUser,
      language,
    );

    // stop here if token is invalid or component unmounted
    if (isValid === false || !this.isComponentMounted) {
      if (!this.isComponentMounted) {
        return;
      }
      if (this.pendingUser) {
        const target = this.pendingUser;
        this.pendingUser = null;
        localStorage.removeItem(pendingUserKey);
        if (!isPendingUserExpired(target)) {
          await this.applyPendingUser(target);
          return;
        }
      }
      setLoading(false);
      return;
    }

    const {
      mustLogin: userMustLogin,
      mustLogout: userMustLogout,
      captivePortalLogoutOnly: userCaptivePortalLogoutOnly,
      repeatLogin: userRepeatLogin,
      proceedToPayment: userProceedToPayment,
      pendingUser,
    } = userData;
    if (pendingUser) {
      if (!isPendingUserExpired(pendingUser)) {
        this.pendingUser = pendingUser;
      }
    }
    const mustLogin = resolveStoredValue(
      captivePortalSyncAuth,
      `${orgSlug}_mustLogin`,
      userMustLogin,
      cookies,
    );
    const mustLogoutKey = `${orgSlug}_mustLogout`;
    const mustLogout = resolveStoredValue(
      captivePortalSyncAuth,
      mustLogoutKey,
      userMustLogout,
      cookies,
    );
    const logoutSubmitted = resolveStoredValue(
      captivePortalSyncAuth,
      `${orgSlug}_logoutFormSubmitted`,
      false,
      cookies,
    );
    const isReturningFromSynchronousLogout = Boolean(logoutSubmitted);
    const repeatLogin = resolveStoredValue(
      captivePortalSyncAuth,
      `${orgSlug}_repeatLogin`,
      userRepeatLogin,
      cookies,
    );
    // Captive-portal-only logout: tear down RADIUS session, keep WLP session intact
    this.captivePortalLogoutOnly = Boolean(
      resolveStoredValue(
        captivePortalSyncAuth,
        `${orgSlug}_captivePortalLogoutOnly`,
        userCaptivePortalLogoutOnly,
        cookies,
      ),
    );
    // Restore proceedToPayment flag that may have been lost during
    // the page reload caused by synchronous captive portal auth.
    const proceedToPayment = resolveStoredValue(
      captivePortalSyncAuth,
      `${orgSlug}_proceedToPayment`,
      userProceedToPayment,
      cookies,
    );
    const {userData: latestUserData} = this.props;
    userData = {
      ...(overrideUserData || {}),
      ...latestUserData,
      ...(validatedUserData || {}),
      mustLogin,
      mustLogout,
      repeatLogin,
    };
    // Apply the persisted proceedToPayment flag to userData if it
    // was restored from cookie/localStorage after a page reload.
    if (
      proceedToPayment !== undefined &&
      proceedToPayment !== userData.proceedToPayment
    ) {
      userData = {
        ...userData,
        proceedToPayment,
      };
      setUserData(userData);
    }
    if (userData.password_expired === true) {
      toast.warning(t`PASSWORD_EXPIRED`);
      setUserData(userData);
      navigate(`/${orgSlug}/change-password`);
      return;
    }
    const {
      radius_user_token: password,
      username,
      email,
      phone_number,
      is_active,
      method,
      is_verified: isVerified,
    } = userData;
    const userInfo = {};
    userInfo.status = "";
    userInfo.email = email;
    if (username !== email && username !== phone_number) {
      userInfo.username = username;
    }
    if (settings.mobile_phone_verification && phone_number) {
      userInfo.phone_number = phone_number;
    }
    this.setState({username, password, userInfo}, () => {
      // if the user is being automatically logged in but it's not
      // active anymore (eg: has been banned)
      // automatically perform log out
      if (is_active === false) {
        this.handleLogout(false);
      }
    });

    // stop here if user is banned
    if (is_active === false) {
      return;
    }

    if (mustLogout) {
      if (isReturningFromSynchronousLogout) {
        // Complete the logout iframe after synchronous form submission
        // reloads the page, without submitting the logout form again.
        this.repeatLogin = Boolean(repeatLogin);
        this.setState({loggedOut: true});
        await this.handleLogoutIframe();
      } else {
        await this.handleLogout(false, repeatLogin);
      }
      return;
    }

    let shouldLogin = mustLogin;
    if (method === "bank_card" && isVerified === false) {
      shouldLogin = shouldLogin && requiresInternet(userData, settings);
    }
    if (this.loginFormRef && this.loginFormRef.current && shouldLogin) {
      storeValue(captivePortalSyncAuth, `${orgSlug}_mustLogin`, false, cookies);
      this.notifyCpLogin(userData);
      this.loginFormRef.current.submit();
    } else if (!shouldLogin) {
      // If the user is already logged in, we need to handle the
      // the response from the captive portal.
      if (captivePortalSyncAuth) {
        this.handleLogin();
      }
      this.finalOperations();
    }
  };

  applyPendingUser = async (pendingUser) => {
    if (!this.isComponentMounted) {
      return;
    }
    const {
      orgSlug,
      cookies,
      setUserData,
      authenticate,
      captivePortalSyncAuth,
      navigate,
    } = this.props;
    const {setLoading} = this.context;
    localStorage.removeItem(`${orgSlug}_pending_user`);
    this.pendingUser = null;
    if (isPendingUserExpired(pendingUser)) {
      setUserData(initialState.userData);
      setLoading(false);
      return;
    }
    const {useSessionStorage, readyAt, expiresAt, ...newUser} = pendingUser;
    cookies.remove(`${orgSlug}_auth_token`, {path: "/"});
    cookies.remove(`${orgSlug}_username`, {path: "/"});
    sessionStorage.removeItem(`${orgSlug}_auth_token`);
    if (newUser.logout_method) {
      localStorage.setItem(`${orgSlug}_logout_method`, newUser.logout_method);
    }
    if (useSessionStorage) {
      sessionStorage.setItem(`${orgSlug}_auth_token`, newUser.auth_token);
    } else {
      cookies.set(`${orgSlug}_auth_token`, newUser.auth_token, {path: "/"});
    }
    const finalUserData = {
      ...initialState.userData,
      ...newUser,
      mustLogin: true,
      mustLogout: false,
    };
    storeValue(captivePortalSyncAuth, `${orgSlug}_mustLogout`, false, cookies);
    storeValue(captivePortalSyncAuth, `${orgSlug}_mustLogin`, true, cookies);
    setUserData(finalUserData);
    if (authenticate) {
      authenticate(true);
    }
    this.setStateSafe({
      loggedOut: false,
      sessionsToLogout: [],
    });
    if (userPendingVerification(finalUserData)) {
      navigate(`/${orgSlug}/complete-signup`);
      return;
    }
    if (!this.isComponentMounted) {
      return;
    }
    await this.initStatus(finalUserData);
  };

  componentWillUnmount() {
    this.isComponentMounted = false;
    clearInterval(this.intervalId);
    clearInterval(this.usageIntervalId);
    clearTimeout(this.usageRetryTimeoutId);
    clearTimeout(this.pendingUserTimeoutId);
    window.removeEventListener("resize", this.updateScreenWidth);
    window.removeEventListener("message", this.handlePostMessage);
  }

  // After captive-portal-only logout: skip redux logout and userData reset to preserve WLP session
  finishCaptivePortalLogoutOnly = () => {
    const {orgSlug, cookies, setUserData, userData} = this.props;
    const {setLoading} = this.context;
    [
      `${orgSlug}_mustLogin`,
      `${orgSlug}_mustLogout`,
      `${orgSlug}_logoutFormSubmitted`,
      `${orgSlug}_captivePortalLogoutOnly`,
    ].forEach((key) => clearStoredValue(key, cookies));
    this.captivePortalLogoutOnly = false;
    this.setStateSafe({loggedOut: false});
    setUserData({
      ...userData,
      mustLogin: undefined,
      mustLogout: undefined,
      captivePortalLogoutOnly: undefined,
    });
    setLoading(false);
    this.finalOperations();
  };

  async finalOperations() {
    const {
      userData,
      orgSlug,
      settings,
      navigate,
      setUserData,
      statusPage,
      internetMode,
      cookies,
    } = this.props;
    const {setLoading} = this.context;
    // if the user needs bank card verification,
    // redirect to payment page and stop here
    if (
      needsVerify("bank_card", userData, settings) ||
      (userData.in_upgrade && userData.payment_url)
    ) {
      // avoid redirect loop from proceed to payment
      if (requiresInternet(userData, settings) && userData.proceedToPayment) {
        // reset proceedToPayment
        setUserData({
          ...userData,
          proceedToPayment: false,
        });
        // Clear persisted proceedToPayment flag
        clearStoredValue(`${orgSlug}_proceedToPayment`, cookies);
        // The continuation is fulfilled by the direct payment-process redirect.
        clearContinuation();
        navigate(`/${orgSlug}/payment/process`);
        return;
      }
      navigate(getPaymentRoute(orgSlug, userData, settings));
      return;
    }

    // if the user is not verified, do not remove the
    // loading overlay unless verification is not needed
    if (
      userData.is_verified ||
      !needsVerify("mobile_phone", userData, settings)
    ) {
      this.dismissCpLogin();
      setLoading(false);
      // if verification is needed, stop here
    } else {
      return;
    }

    if (!this.isComponentMounted) {
      return;
    }

    const continuation = readContinuation(orgSlug);
    if (continuation && continuation.username === userData.username) {
      const {url} = takeContinuation(orgSlug, userData.username);
      if (!isRoute(url, orgSlug, routes.status)) {
        navigate(url, {replace: true});
        return;
      }
    } else if (continuation && continuation.username) {
      clearContinuation();
    }

    // if everything went fine, load the user sessions
    await this.getUserActiveRadiusSessions();
    await this.getUserPastRadiusSessions();
    this.intervalId = setInterval(async () => {
      await this.getUserActiveRadiusSessions();
      this.logoutIfCurrentRadiusSessionIsInactive();
    }, 60000);
    // We don't show radius usage in the internet mode.
    if (
      (statusPage.radius_usage_enabled || settings.subscriptions) &&
      !internetMode
    ) {
      await this.getUserRadiusUsage();
      this.usageIntervalId = setInterval(() => {
        this.getUserRadiusUsage();
      }, 60000);
    }

    window.addEventListener("resize", this.updateScreenWidth);
    this.updateSpinner();
  }

  async getUserRadiusSessions(params) {
    const {cookies, orgSlug, logout, userData, setUserData} = this.props;
    const url = getUserRadiusSessionsUrl(orgSlug);
    const auth_token = cookies.get(`${orgSlug}_auth_token`);
    handleSession(orgSlug, auth_token, cookies);
    const options = {};
    try {
      const response = await axios({
        method: "get",
        headers: {
          "content-type": "application/x-www-form-urlencoded",
          Authorization: `Bearer ${userData.auth_token}`,
        },
        url,
        params,
      });
      const {headers} = response;
      if (params.is_open) {
        options.activeSessions = response.data;
        options.sessionsToLogout = response.data;
      } else {
        const {pastSessions} = this.state;
        options.pastSessions =
          params.page === 1
            ? response.data
            : pastSessions.concat(response.data);
        options.currentPage = params.page;
      }
      options.hasMoreSessions =
        "link" in headers && headers.link.includes("next");
      this.setStateSafe(options);
      return true;
    } catch (error) {
      if (!this.isComponentMounted) {
        return false;
      }
      // logout only if unauthorized or forbidden
      if (
        error.response &&
        (error.response.status === 401 || error.response.status === 403)
      ) {
        const pendingUserKey = `${orgSlug}_pending_user`;
        if (
          this.pendingUser ||
          localStorage.getItem(pendingUserKey) ||
          (userData && userData.pendingUser)
        ) {
          this.pendingUser = null;
          localStorage.removeItem(pendingUserKey);
          if (userData && userData.pendingUser) {
            setUserData({...userData, pendingUser: undefined});
          }
        }
        logout(cookies, orgSlug);
        toast.error(t`ERR_OCCUR`, {
          onOpen: () => toast.dismiss(mainToastId),
        });
      }
      logError(error, t`ERR_OCCUR`);
      return false;
    }
  }

  async getUserRadiusUsage() {
    const {
      cookies,
      orgSlug,
      logout,
      userData,
      setUserData,
      settings,
      statusPage,
      planExhausted,
      setPlanExhausted,
    } = this.props;
    const {warningMessage} = this.state;
    const url = getUserRadiusUsageUrl(orgSlug);
    const auth_token = cookies.get(`${orgSlug}_auth_token`);
    handleSession(orgSlug, auth_token, cookies);
    const options = {radiusUsageSpinner: false};
    let isPlanExhausted = false;
    try {
      const response = await axios({
        method: "get",
        headers: {
          "content-type": "application/x-www-form-urlencoded",
          Authorization: `Bearer ${userData.auth_token}`,
        },
        url,
      });
      options.userPlan = response.data.plan || {};
      options.userChecks = Array.isArray(response.data.checks)
        ? response.data.checks
        : [];
      const hasUsageChecks = options.userChecks.length > 0;
      const hasSubscriptionPlan = Boolean(
        settings.subscriptions && options.userPlan.name,
      );
      options.showUsageOverview =
        (statusPage.radius_usage_enabled && hasUsageChecks) ||
        hasSubscriptionPlan;
      if (hasUsageChecks) {
        const isAnyQuotaExceeded = options.userChecks.some((check) => {
          const quota = Number(check.value);
          const usage = check.result;
          return quota > 0 && usage >= quota;
        });
        const allQuotasZero = options.userChecks.every(
          (check) => Number(check.value) === 0,
        );
        isPlanExhausted = isAnyQuotaExceeded || allQuotasZero;
      }
      if (isPlanExhausted && !warningMessage) {
        options.warningMessage = "USAGE_LIMIT_EXHAUSTED_TXT";
      } else if (
        !isPlanExhausted &&
        warningMessage === "USAGE_LIMIT_EXHAUSTED_TXT"
      ) {
        options.warningMessage = null;
      }
      if (planExhausted !== isPlanExhausted) {
        setPlanExhausted(isPlanExhausted);
        if (isPlanExhausted) {
          toast.info(t`PLAN_EXHAUSTED_TOAST`, {
            toastId: mainToastId,
          });
        }
      }
      this.setStateSafe(options);
    } catch (error) {
      if (!this.isComponentMounted) {
        return;
      }
      if (error.response) {
        // Do not retry for client side errors
        if (error.response.status >= 400 && error.response.status < 500) {
          // Logout only if unauthorized or forbidden
          this.setStateSafe({showUsageOverview: false});
          if (error.response.status === 401 || error.response.status === 403) {
            const pendingUserKey = `${orgSlug}_pending_user`;
            if (
              this.pendingUser ||
              localStorage.getItem(pendingUserKey) ||
              (userData && userData.pendingUser)
            ) {
              this.pendingUser = null;
              localStorage.removeItem(pendingUserKey);
              if (userData && userData.pendingUser) {
                setUserData({...userData, pendingUser: undefined});
              }
            }
            logout(cookies, orgSlug);
            toast.error(t`ERR_OCCUR`, {
              onOpen: () => toast.dismiss(mainToastId),
            });
          } else {
            logError(error, t`ERR_OCCUR`);
          }
          return;
        }
      }
      logError(error, t`ERR_OCCUR`);
      this.usageRetryTimeoutId = setTimeout(this.getUserRadiusUsage, 10000);
    }
  }

  getPlansSuccessCallback(plans) {
    this.setStateSafe({
      upgradePlans: plans.filter((plan) => plan.price !== "0.00"),
    });
  }

  async upgradeUserPlan(event) {
    const {
      language,
      orgSlug,
      cookies,
      userData,
      navigate,
      setUserData,
      settings,
    } = this.props;
    const auth_token = cookies.get(`${orgSlug}_auth_token`);
    const {upgradePlans} = this.state;
    handleSession(orgSlug, auth_token, cookies);
    return upgradePlan(
      orgSlug,
      upgradePlans[event.target.value].id,
      userData.auth_token,
      language,
    )
      .then((response) => {
        toast.success(t`SUCCESS_UPGRADE_PLAN`, {
          onOpen: () => toast.dismiss(mainToastId),
        });
        const nextUserData = {
          ...userData,
          ...response,
          // Token consumed by portal login; clear so validateToken refetches one
          radius_user_token: undefined,
        };
        setUserData(nextUserData);
        navigate(getPaymentRoute(orgSlug, nextUserData, settings));
      })
      .catch((error) => {
        const errorText = getErrorText(error, t`ERR_OCCUR`);
        toast.error(errorText);
        logError(error, "Error while upgrading plan");
      });
  }

  async getUserActiveRadiusSessions(params = {}) {
    const para = {
      is_open: true,
      ...params,
    };
    return this.getUserRadiusSessions(para);
  }

  async getUserPastRadiusSessions(params = {}) {
    const para = {
      page: 1,
      is_open: false,
      ...params,
    };
    await this.getUserRadiusSessions(para);
  }

  async logoutIfCurrentRadiusSessionIsInactive() {
    // If OpenWISP no longer reports an active session for this MAC address,
    // the NAS has likely terminated the connection (e.g. due to Idle-Timeout).
    // In that case, log out the user from the WiFi Login Pages to keep the UI
    // consistent and allow them to reconnect quickly.
    const {internetMode, cookies, orgSlug} = this.props;
    if (internetMode) {
      return;
    }

    const mac = cookies.get(`${orgSlug}_macaddr`);
    if (!mac) {
      // Cannot determine session state without a MAC address.
      return;
    }

    const {activeSessions} = this.state;
    const isCurrentSessionActive = activeSessions.some(
      (session) => session.calling_station_id === mac,
    );
    if (!isCurrentSessionActive) {
      // Session for this MAC is no longer active on the NAS — log out from WLP.
      // The "true" argument ensures the user can quickly sign in again.
      await this.handleLogout(true, false, "error", t`INACTIVE_SESSION_LOGOUT`);
    }
  }

  handleLogout = async (
    userAutoLogin,
    repeatLogin = false,
    toastLevel = "success",
    toastMessage = t`LOGOUT_SUCCESS`,
  ) => {
    const {setLoading} = this.context;
    const {
      orgSlug,
      logout,
      cookies,
      setUserData,
      internetMode,
      captivePortalSyncAuth,
    } = this.props;
    const macaddr = cookies.get(`${orgSlug}_macaddr`);
    const params = {calling_station_id: macaddr};
    if (!this.captivePortalLogoutOnly) {
      localStorage.setItem("userAutoLogin", String(userAutoLogin));
    }
    setLoading(true);
    const wasSwitching = Boolean(this.pendingUser);
    const lookupOk = await this.getUserActiveRadiusSessions(params);
    if (lookupOk === false && wasSwitching) {
      setLoading(false);
      return;
    }
    const {sessionsToLogout} = this.state;

    // In internet mode there is no captive portal session to tear down, so
    // skip the logout form and settle the page directly below.
    if (sessionsToLogout.length > 0 && !internetMode) {
      if (this.logoutFormRef && this.logoutFormRef.current) {
        if (!repeatLogin) {
          this.setStateSafe({loggedOut: true});
        } else {
          this.repeatLogin = true;
        }
        storeValue(
          captivePortalSyncAuth,
          `${orgSlug}_mustLogout`,
          true,
          cookies,
        );
        if (this.captivePortalLogoutOnly) {
          storeValue(
            captivePortalSyncAuth,
            `${orgSlug}_captivePortalLogoutOnly`,
            true,
            cookies,
          );
        }
        storeValue(
          captivePortalSyncAuth,
          `${orgSlug}_logoutFormSubmitted`,
          true,
          cookies,
        );
        this.logoutFormRef.current.submit();
        return;
      }
    }

    if (repeatLogin) {
      // no portal session to log out, so just log in again
      const {userData} = this.props;
      this.repeatLogin = false;
      // Prevent logout flags from restarting the flow after synchronous login.
      clearStoredValue(`${orgSlug}_mustLogout`, cookies);
      clearStoredValue(`${orgSlug}_logoutFormSubmitted`, cookies);
      clearStoredValue(`${orgSlug}_repeatLogin`, cookies);
      setUserData({
        ...userData,
        mustLogout: undefined,
        repeatLogin: undefined,
      });
      if (this.loginFormRef && this.loginFormRef.current) {
        this.notifyCpLogin(userData);
        this.loginFormRef.current.submit();
      } else {
        setLoading(false);
      }
      return;
    }
    // No active portal session; settle page directly for captive-portal-only logout
    if (this.captivePortalLogoutOnly) {
      this.finishCaptivePortalLogoutOnly();
      return;
    }
    logout(cookies, orgSlug, userAutoLogin);
    if (this.pendingUser) {
      const targetUser = this.pendingUser;
      this.pendingUser = null;
      const expiresAt = targetUser.expiresAt || Date.now() + 60000;
      localStorage.setItem(
        `${orgSlug}_pending_user`,
        JSON.stringify({
          ...targetUser,
          readyAt: Date.now(),
          expiresAt,
        }),
      );
      if (!this.isComponentMounted) {
        return;
      }
      await this.applyPendingUser(targetUser);
      return;
    }
    setUserData(initialState.userData);
    setLoading(false);
    toast[toastLevel](toastMessage);
  };

  /*
   * We use <iframe> to perform the POST to the captive portal login URL
   * so that the request is transparent for the user, which does not need
   * to be redirected to a different URL and then come back again.
   */
  handleLoginIframe = () => {
    if (!this.loginIframeRef || !this.loginIframeRef.current) {
      return;
    }
    const {userData, setUserData} = this.props;
    userData.mustLogin = false;
    setUserData(userData);
    /* eslint-disable-next-line no-underscore-dangle */
    this._handleLogin("iframe");
  };

  handleLogin = () => {
    /* eslint-disable-next-line no-underscore-dangle */
    this._handleLogin("window");
  };

  /* eslint-disable-next-line no-underscore-dangle */
  _handleLogin = (mode) => {
    const {
      captivePortalLoginForm,
      captivePortalSyncAuth,
      cookies,
      orgSlug,
      logout,
    } = this.props;
    try {
      const location =
        mode === "iframe"
          ? this.loginIframeRef.current.contentWindow.location
          : window.location;
      const title =
        mode === "iframe"
          ? this.loginIframeRef.current.contentDocument.title
          : document.title;
      const searchParams = new URLSearchParams(location.search);
      const reply = searchParams.get("reply");
      const macaddr = searchParams.get(
        captivePortalLoginForm.macaddr_param_name,
      );
      if (title.indexOf("404") >= 0) {
        logout(cookies, orgSlug);
      }
      if (reply) {
        clearContinuation();
        if (!toast.isActive(mainToastId)) {
          toast.error(getDynamicTranslation(reply));
        }
      }
      if (macaddr) {
        cookies.set(`${orgSlug}_macaddr`, macaddr, {path: "/"});
      }
    } catch {
      //
    }
    if (!captivePortalSyncAuth) {
      this.finalOperations();
    }
  };

  // eslint-disable-next-line class-methods-use-this
  handleSamlLogout = (saml_logout_url) => {
    window.location.assign(saml_logout_url);
  };

  /*
   * We use <iframe> to perform the POST to the captive portal logout URL
   * so that the request is transparent for the user, which does not need
   * to be redirected to a different URL and then come back again.
   */
  handleLogoutIframe = async () => {
    if (!this.logoutIframeRef || !this.logoutIframeRef.current) {
      return;
    }
    const {
      setUserData,
      statusPage,
      orgSlug,
      logout,
      cookies,
      captivePortalLogoutForm,
      captivePortalSyncAuth,
    } = this.props;
    const {saml_logout_url} = statusPage;
    const {loggedOut} = this.state;
    const {repeatLogin} = this;
    const {setLoading} = this.context;
    const {wait_after} = captivePortalLogoutForm;
    const logoutMethodKey = `${orgSlug}_logout_method`;
    const logoutMethod = localStorage.getItem(logoutMethodKey);
    const userAutoLogin = localStorage.getItem("userAutoLogin") === "true";
    if (
      !repeatLogin &&
      (loggedOut ||
        resolveStoredValue(
          captivePortalSyncAuth,
          `${orgSlug}_mustLogout`,
          false,
          cookies,
        ))
    ) {
      clearStoredValue(`${orgSlug}_logoutFormSubmitted`, cookies);
      const captivePortalLogoutOnly =
        this.captivePortalLogoutOnly ||
        resolveStoredValue(
          captivePortalSyncAuth,
          `${orgSlug}_captivePortalLogoutOnly`,
          false,
          cookies,
        );
      // Portal session already torn down; keep WLP session for captive-portal-only logout
      if (captivePortalLogoutOnly) {
        this.finishCaptivePortalLogoutOnly();
        return;
      }
      logout(cookies, orgSlug, userAutoLogin);
      toast.success(t`LOGOUT_SUCCESS`);

      if (this.pendingUser) {
        const targetUser = this.pendingUser;
        this.pendingUser = null;
        localStorage.removeItem(logoutMethodKey);
        const expiresAt =
          targetUser.expiresAt || Date.now() + (wait_after || 0) + 60000;
        localStorage.setItem(
          `${orgSlug}_pending_user`,
          JSON.stringify({
            ...targetUser,
            readyAt: Date.now() + (wait_after || 0),
            expiresAt,
          }),
        );
        toast.info(t`PLEASE_WAIT`, {autoClose: wait_after});
        this.pendingUserTimeoutId = setTimeout(async () => {
          if (!this.isComponentMounted) {
            return;
          }
          await this.applyPendingUser(targetUser);
        }, wait_after);
        return;
      }

      if (saml_logout_url && logoutMethod === "saml") {
        toast.info(t`PLEASE_WAIT`, {autoClose: wait_after});
        setTimeout(async () => {
          localStorage.removeItem(logoutMethodKey);
          this.handleSamlLogout(saml_logout_url);
        }, wait_after);
        return;
      }
      setUserData(initialState.userData);
      setLoading(false);
    }

    if (repeatLogin) {
      this.repeatLogin = false;
      clearStoredValue(`${orgSlug}_mustLogout`, cookies);
      clearStoredValue(`${orgSlug}_logoutFormSubmitted`, cookies);
      clearStoredValue(`${orgSlug}_repeatLogin`, cookies);
      toast.info(t`PLEASE_WAIT`, {autoClose: wait_after});
      setTimeout(async () => {
        toast.info(t`PLEASE_LOGIN`, {autoClose: 10000});
        const {userData} = this.props;
        setUserData({
          ...userData,
          mustLogout: undefined,
          repeatLogin: undefined,
        });
        setLoading(false);
        if (this.loginFormRef && this.loginFormRef.current) {
          this.notifyCpLogin(userData);
          this.loginFormRef.current.submit();
        }
      }, wait_after);
    }
  };

  handlePostMessage = async (event) => {
    const {
      captivePortalLoginForm,
      logout,
      cookies,
      orgSlug,
      setInternetMode,
      setPlanExhausted,
      setUserData,
      userData,
      captivePortalSyncAuth,
    } = this.props;
    const {setLoading} = this.context;
    const {message, type, warningMessage, showUpgradeBtn, planExhausted} =
      event.data;

    // Only accept messages from trusted origins,
    // For more info read: https://developer.mozilla.org/en-US/docs/Web/API/Window/postMessage#security_concern
    const trustedOrigin =
      event.origin === new URL(captivePortalLoginForm.action).origin ||
      event.origin === window.location.origin;

    if (
      !trustedOrigin ||
      !type ||
      // internet-mode will not contain message, but message
      // is required for authError and authMessage type
      (!message && type !== "internet-mode")
    ) {
      return;
    }

    switch (type) {
      case "authMessage": {
        setLoading(true);
        toast.dismiss();
        toast.info(getDynamicTranslation(message), {toastId: mainToastId});
        const proceedToPayment = resolveStoredValue(
          captivePortalSyncAuth,
          `${orgSlug}_proceedToPayment`,
          userData.proceedToPayment,
          cookies,
        );
        if (proceedToPayment && !userData.proceedToPayment) {
          setUserData({...userData, proceedToPayment});
        }
        this.setStateSafe(
          {
            warningMessage: warningMessage || "USAGE_LIMIT_EXHAUSTED_TXT",
            ...(showUpgradeBtn !== undefined && {showUpgradeBtn}),
          },
          () => {
            // Only set planExhausted if the captive portal explicitly
            // indicates plan exhaustion. For backward compatibility,
            // default to true when the flag is not provided.
            if (planExhausted !== false) {
              setPlanExhausted(true);
            }
            // When redirected to /status solely to complete captive portal
            // login before payment, keep the loader on so the status page
            // contents stay hidden while finalOperations() navigates away.
            if (!proceedToPayment) {
              setLoading(false);
            }
          },
        );
        break;
      }
      case "authError":
        setLoading(true);
        toast.dismiss();
        toast.error(getDynamicTranslation(message), {
          autoClose: 10000,
          toastId: mainToastId,
        });
        this.setStateSafe({loggedOut: true}, () => {
          // Logout after state update and a small delay
          // The delay ensures the component has sufficient time to unmount
          // and complete any ongoing XHR requests. Without this, erroring
          // requests may trigger error toast messages.
          setTimeout(() => {
            logout(cookies, orgSlug);
            setLoading(false);
          }, 250);
        });
        break;
      case "internet-mode":
        if (!captivePortalSyncAuth) {
          setInternetMode(true);
        }
        break;
      default:
        // Unknown message type, do nothing
        break;
    }
  };

  updateScreenWidth = () => {
    this.setStateSafe({screenWidth: window.innerWidth});
  };

  updateSpinner = () => {
    const {activeSessions, pastSessions} = this.state;
    this.setStateSafe({
      loadSpinner: activeSessions.length || pastSessions.length,
    });
  };

  toggleModal = () => {
    const {modalActive} = this.state;
    this.setStateSafe({modalActive: !modalActive});
  };

  toggleUpgradePlanModal = async () => {
    const {orgSlug, language} = this.props;
    const {upgradePlanModalActive, upgradePlans} = this.state;
    this.setStateSafe({upgradePlanModalActive: !upgradePlanModalActive});
    if (!upgradePlans.length) {
      await getPlans(orgSlug, language, this.getPlansSuccessCallback);
    }
  };

  async handleSessionLogout(session) {
    this.setStateSafe({
      sessionsToLogout: [session],
      pastSessions: [],
      activeSessions: [],
      currentPage: 0,
      hasMoreSessions: true,
    });
    const {setLoading} = this.context;
    if (this.logoutFormRef && this.logoutFormRef.current) {
      this.logoutFormRef.current.submit();
    }
    setLoading(true);
    await this.getUserPastRadiusSessions();
    await this.getUserActiveRadiusSessions();
    setLoading(false);
  }

  async fetchMoreSessions() {
    const {currentPage} = this.state;
    await this.getUserPastRadiusSessions({page: currentPage + 1});
  }

  // eslint-disable-next-line class-methods-use-this
  getDuration = (seconds) => {
    const number = Number(seconds);
    const h = Math.floor(number / 3600);
    const m = Math.floor((number % 3600) / 60);
    const s = Math.floor((number % 3600) % 60);
    const hDisplay = h > 0 ? h + (h === 1 ? " hr " : " hrs ") : "";
    const mDisplay = m > 0 ? m + (m === 1 ? " min " : " mins ") : "";
    const sDisplay = s > 0 ? s + (s === 1 ? " sec " : " secs ") : "";
    return hDisplay + mDisplay + sDisplay;
  };

  // eslint-disable-next-line class-methods-use-this
  getDateTimeFormat = (language, time_option, date) => {
    if (typeof Intl !== "undefined") {
      return new Intl.DateTimeFormat(language, time_option).format(
        new Date(date),
      );
    }
    return String(new Date(date));
  };

  getLargeTableRow = (session, sessionSettings, showLogoutButton = false) => {
    const {language, statusPage} = this.props;
    const {accounting_swap_octets} = statusPage;
    let downloadOctets = session.input_octets;
    let uploadOctets = session.output_octets;

    if (accounting_swap_octets) {
      downloadOctets = session.output_octets;
      uploadOctets = session.input_octets;
    }
    const time_option = {
      dateStyle: "medium",
      timeStyle: "short",
      hour12: false,
    };
    const activeSessionText = t`ACCT_ACTIVE`;
    return (
      <>
        <td>
          {this.getDateTimeFormat(language, time_option, session.start_time)}
        </td>
        <td>
          {session.stop_time === null
            ? activeSessionText
            : this.getDateTimeFormat(language, time_option, session.stop_time)}
        </td>
        <td>{this.getDuration(session.session_time)}</td>
        <td>{filesize(downloadOctets, {round: 0})}</td>
        <td>{filesize(uploadOctets, {round: 0})}</td>
        <td>
          {session.calling_station_id}
          {session.stop_time == null && showLogoutButton && (
            <input
              type="button"
              className="button small session-logout"
              value={t`LOGOUT`}
              onClick={() => {
                this.handleSessionLogout(session);
              }}
            />
          )}
        </td>
      </>
    );
  };

  getSmallTableRow = (session, session_info) => {
    const {captivePortalLogoutForm, language, statusPage} = this.props;
    const {accounting_swap_octets} = statusPage;
    let downloadOctets = session.input_octets;
    let uploadOctets = session.output_octets;

    if (accounting_swap_octets) {
      downloadOctets = session.output_octets;
      uploadOctets = session.input_octets;
    }
    const time_option = {
      dateStyle: "medium",
      timeStyle: "short",
      hour12: false,
    };
    const activeSessionText = session_info.settings.active_session;
    return (
      <tbody key={session.session_id}>
        <tr
          key={`${session.session_id}start_time`}
          className={session.stop_time === null ? "active-session" : ""}
        >
          <th>{session_info.header.start_time}:</th>
          <td>
            {this.getDateTimeFormat(language, time_option, session.start_time)}
          </td>
        </tr>
        <tr
          key={`${session.session_id}stop_time`}
          className={session.stop_time === null ? "active-session" : ""}
        >
          <th>{session_info.header.stop_time}:</th>
          <td>
            {session.stop_time === null
              ? activeSessionText
              : this.getDateTimeFormat(
                  language,
                  time_option,
                  session.stop_time,
                )}
          </td>
        </tr>
        <tr
          key={`${session.session_id}duration`}
          className={session.stop_time === null ? "active-session" : ""}
        >
          <th>{session_info.header.duration}:</th>
          <td>{this.getDuration(session.session_time)}</td>
        </tr>
        <tr
          key={`${session.session_id}download`}
          className={session.stop_time === null ? "active-session" : ""}
        >
          <th>{session_info.header.download}:</th>
          <td>{filesize(downloadOctets, {round: 0})}</td>
        </tr>
        <tr
          key={`${session.session_id}upload`}
          className={session.stop_time === null ? "active-session" : ""}
        >
          <th>{session_info.header.upload}:</th>
          <td>{filesize(uploadOctets, {round: 0})}</td>
        </tr>
        <tr
          key={`${session.session_id}device_address`}
          className={session.stop_time === null ? "active-session" : ""}
        >
          <th>{session_info.header.device_address}:</th>
          <td>{session.calling_station_id}</td>
        </tr>
        {session.stop_time == null &&
          captivePortalLogoutForm.logout_by_session && (
            <tr key={`${session.session_id}logout`} className="active-session">
              <td className="row logout" colSpan="2">
                <input
                  type="button"
                  className="button full"
                  value={t`LOGOUT`}
                  onClick={() => {
                    this.handleSessionLogout(session);
                  }}
                  aria-label={t`LOGOUT`}
                />
              </td>
            </tr>
          )}
      </tbody>
    );
  };

  getLargeTable = (session_info) => {
    const {activeSessions, pastSessions} = this.state;
    const {captivePortalLogoutForm} = this.props;
    const showLogoutButton =
      captivePortalLogoutForm.logout_by_session && activeSessions.length > 1;
    return (
      <table className="large-table bg">
        <thead>
          <tr>
            {Object.keys(session_info.header).map((key) => (
              <th key={key}>{session_info.header[key]}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {activeSessions.map((session) => (
            <tr
              key={session.session_id}
              className={session.stop_time === null ? "active-session" : ""}
            >
              {this.getLargeTableRow(
                session,
                session_info.settings,
                showLogoutButton,
              )}
            </tr>
          ))}
          {pastSessions.map((session) => (
            <tr
              key={session.session_id}
              className={session.stop_time === null ? "active-session" : ""}
            >
              {this.getLargeTableRow(session, session_info.settings)}
            </tr>
          ))}
        </tbody>
      </table>
    );
  };

  getSmallTable = (session_info) => {
    const {activeSessions, pastSessions} = this.state;
    return (
      <table className="small-table bg">
        {activeSessions.map((session) =>
          this.getSmallTableRow(session, session_info),
        )}
        {pastSessions.map((session) =>
          this.getSmallTableRow(session, session_info),
        )}
      </table>
    );
  };

  getTable = (session_info) => {
    const {screenWidth} = this.state;
    if (screenWidth > 656) {
      return this.getLargeTable(session_info);
    }
    return this.getSmallTable(session_info);
  };

  // eslint-disable-next-line class-methods-use-this
  getSpinner = () => <Loader full={false} small />;

  // eslint-disable-next-line class-methods-use-this
  getSessionInfo = () => ({
    header: {
      start_time: t`ACCT_START_TIME`,
      stop_time: t`ACCT_STOP_TIME`,
      duration: t`ACCT_DURATION`,
      download: t`ACCT_DOWNLOAD`,
      upload: t`ACCT_UPLOAD`,
      device_address: t`ACCT_DEVICE_ADDRESS`,
    },
    settings: {
      active_session: t`ACCT_ACTIVE`,
    },
  });

  // eslint-disable-next-line class-methods-use-this
  getUserInfo = () => ({
    status: {
      text: t`STATUS`,
      value: t`LOGGED_IN`,
    },
    email: {
      text: t`EMAIL`,
    },
    username: {
      text: t`USERNAME`,
    },
    phone_number: {
      text: t`PHONE_NUMBER`,
    },
  });

  // eslint-disable-next-line class-methods-use-this
  getUserCheckFormattedValue = (value, type, result) => {
    const total = Number(value);
    const used = Number(result);
    if (!Number.isFinite(total) || !Number.isFinite(used)) {
      return t`N/A`;
    }
    const remaining = Math.max(0, total - used);
    switch (type) {
      case "bytes":
        return formatUsageBytes(remaining);
      case "seconds":
        return remaining === 0
          ? `0${t`TIME_MINUTE_ABBR`}`
          : formatUsageTime(remaining);
      default:
        return `${remaining}`;
    }
  };

  // eslint-disable-next-line class-methods-use-this
  getUserCheckUsedValue = (value, type, result, multiline = false) => {
    const total = Number(value);
    const resultNumber = Number(result);
    if (!Number.isFinite(total) || !Number.isFinite(resultNumber)) {
      return t`N/A`;
    }
    const used = Math.min(resultNumber, total);
    let usedFormatted = used;
    let totalFormatted = total;
    if (type === "bytes") {
      usedFormatted = formatUsageBytes(used);
      totalFormatted = formatUsageBytes(total);
    } else if (type === "seconds") {
      usedFormatted = formatUsageTime(used);
      totalFormatted = formatUsageTime(total);
    }
    const usedValue = `${usedFormatted} ${t`USAGE_USED_OF`} ${totalFormatted}`;
    return multiline
      ? `${usedFormatted}\n${t`USAGE_USED_OF`} ${totalFormatted}`
      : usedValue;
  };

  // eslint-disable-next-line class-methods-use-this
  getResetTimeRemaining = (resetTimestamp) => {
    if (!resetTimestamp) {
      return null;
    }
    const now = Math.floor(Date.now() / 1000);
    const secondsRemaining = resetTimestamp - now;
    if (secondsRemaining <= 0) {
      return null;
    }
    return formatUsageTime(secondsRemaining);
  };

  // eslint-disable-next-line class-methods-use-this
  getWarningMessage = (message) => {
    if (message === "USAGE_LIMIT_EXHAUSTED_TXT") {
      return t`USAGE_LIMIT_EXHAUSTED_TXT`;
    }
    return getDynamicTranslation(message);
  };

  // eslint-disable-next-line class-methods-use-this
  getUsageClass = (value, result) => {
    const numValue = Number(value);
    const numResult = Number(result);
    // Default to green (low usage) if value is 0 or non-numeric
    if (!numValue || Number.isNaN(numValue)) {
      return "usage-low";
    }
    const usagePercentage = (numResult / numValue) * 100;
    if (usagePercentage <= 50) {
      return "usage-low";
    }
    if (usagePercentage <= 80) {
      return "usage-medium";
    }
    return "usage-high";
  };

  renderUsageCheckContentSmall = (check, usageClass, icon, label) => {
    const remaining = this.getUserCheckFormattedValue(
      check.value,
      check.type,
      check.result,
    );
    return (
      <div className={`usage-check-content ${usageClass}`}>
        <div className="usage-check-header">
          <span
            aria-hidden="true"
            className={`usage-check-icon ${icon}-icon`}
          />
          <div>{label}</div>
        </div>
        <div className="usage-progress-details">
          <div className="usage-progress-wrapper">
            <CircularProgressbarWithChildren
              id={check.attribute}
              strokeWidth={12}
              value={check.result}
              maxValue={check.value}
              aria-label={label}
            >
              <div className="usage-progress-text">
                <strong>{remaining}</strong>
                <div className="usage-progress-remaining">{t`USAGE_REMAINING`}</div>
              </div>
            </CircularProgressbarWithChildren>
          </div>
          <div className="usage-check-used">
            {this.getUserCheckUsedValue(
              check.value,
              check.type,
              check.result,
              true,
            )}
          </div>
        </div>
      </div>
    );
  };

  renderUsageCheckContentBig = (check, usageClass, icon, label) => {
    const percentage = (check.result / check.value) * 100;
    const remaining = this.getUserCheckFormattedValue(
      check.value,
      check.type,
      check.result,
    );
    return (
      <div className={`usage-check-content ${usageClass}`}>
        <div className="usage-check-header">
          <span
            aria-hidden="true"
            className={`usage-check-icon ${icon}-icon`}
          />
          <div>{label}</div>
        </div>
        <div className="usage-progress-wrapper-big">
          <div className="usage-progress-bar-container">
            <div
              className="usage-progress-bar-fill"
              role="progressbar"
              aria-label={label}
              aria-valuemin={0}
              aria-valuemax={check.value}
              aria-valuenow={Math.min(check.result, check.value)}
              style={{
                width: `${Math.min(percentage, 100)}%`,
              }}
            />
          </div>
          <div className="usage-progress-text-bottom">
            <div className="usage-progress-summary-used">
              {this.getUserCheckUsedValue(
                check.value,
                check.type,
                check.result,
              )}
            </div>
            <div className="usage-progress-summary-remaining">
              {remaining} {t`USAGE_REMAINING`}
            </div>
          </div>
        </div>
      </div>
    );
  };

  // eslint-disable-next-line class-methods-use-this
  renderUsageCheckUnavailable = (usageClass, icon, label) => (
    <div
      className={`usage-check-content usage-check-unavailable ${usageClass}`}
    >
      <div className="usage-check-header">
        <span aria-hidden="true" className={`usage-check-icon ${icon}-icon`} />
        <div>{label}</div>
      </div>
      <div>{t`USAGE_UNAVAILABLE`}</div>
    </div>
  );

  render() {
    const {
      statusPage,
      language,
      orgSlug,
      captivePortalLoginForm,
      captivePortalLogoutForm,
      captivePortalSyncAuth,
      isAuthenticated,
      userData,
      internetMode,
      planExhausted,
      settings,
      defaultLanguage,
    } = this.props;
    const radialUsageDisplay = ["disabled", "small"].includes(
      statusPage.radial_usage_display,
    )
      ? statusPage.radial_usage_display
      : "narrow";
    const {links} = statusPage;
    const {
      username,
      password,
      userInfo,
      activeSessions,
      userChecks,
      userPlan,
      pastSessions,
      sessionsToLogout,
      hasMoreSessions,
      loadSpinner,
      showUsageOverview,
      screenWidth,
      radiusUsageSpinner,
      upgradePlanModalActive,
      upgradePlans,
      showUpgradeBtn,
      warningMessage,
      modalActive,
      rememberMe,
    } = this.state;
    // Select the radial layout for the configured screen-width range.
    const useRadial =
      (radialUsageDisplay === "small" && screenWidth < 768) ||
      (radialUsageDisplay === "narrow" && screenWidth <= 480);
    const usageBoxClass = useRadial
      ? "usage-box-inner-small"
      : "usage-box-inner-big";
    const renderUsageCheck = useRadial
      ? this.renderUsageCheckContentSmall
      : this.renderUsageCheckContentBig;
    const now = Math.floor(Date.now() / 1000);
    const resetTimes = userChecks
      .map(({reset}) => Number(reset))
      .filter((reset) => Number.isFinite(reset) && reset > now);
    const nextResetTime = resetTimes.length ? Math.min(...resetTimes) : null;
    const usageResetTime = this.getResetTimeRemaining(nextResetTime);
    const user_info = this.getUserInfo();
    const contentArr = t`STATUS_CONTENT`.split("\n");
    if (planExhausted) {
      user_info.status.value = t`TRAFFIC_EXHAUSTED`;
    }
    userInfo.status = user_info.status.value;
    return (
      <>
        <InfoModal
          active={modalActive}
          toggleModal={this.toggleModal}
          handleResponse={this.handleLogout}
          content={<p className="message">{t`LOGOUT_MODAL_CONTENT`}</p>}
        />
        <div className="container content flex-wrapper" id="status">
          {settings.subscriptions && upgradePlans.length > 0 && (
            <InfoModal
              id="upgrade-plan-modal"
              active={upgradePlanModalActive}
              toggleModal={this.toggleUpgradePlanModal}
              handleResponse={() => {}}
              isConfirmationDialog={false}
              isScrollable
              content={
                (upgradePlans.length &&
                  getPlanSelection(
                    defaultLanguage,
                    upgradePlans,
                    null,
                    this.upgradeUserPlan,
                  )) || <>{this.getSpinner()}</>
              }
            />
          )}
          {(statusPage.radius_usage_enabled || settings.subscriptions) &&
            showUsageOverview &&
            !internetMode && (
              <div className="usage-overview bg row">
                {radiusUsageSpinner ? (
                  <div className="usage-overview-loader">
                    {this.getSpinner()}
                  </div>
                ) : (
                  <>
                    <div className="usage-overview-title">{t`USAGE_OVERVIEW`}</div>
                    {settings.subscriptions && userPlan.name && (
                      <p className="usage-overview-subscription">
                        {t`CURRENT_SUBSCRIPTION_TXT`}
                        {"\u00a0"}
                        <strong>{getDynamicTranslation(userPlan.name)}</strong>
                      </p>
                    )}
                    {statusPage.radius_usage_enabled &&
                      userChecks.length > 0 && (
                        <div className="usage-details">
                          <div className="usage-checks-container">
                            {userChecks.map((check) => {
                              const valueNum = getUsageNumber(check.value);
                              const resultNum = getUsageNumber(check.result);
                              if (
                                valueNum === null ||
                                valueNum <= 0 ||
                                !["seconds", "bytes"].includes(check.type)
                              ) {
                                return null;
                              }
                              const usageClass = this.getUsageClass(
                                valueNum,
                                resultNum,
                              );
                              const icon =
                                check.type === "seconds" ? "timer" : "data";
                              const label =
                                check.type === "seconds"
                                  ? t`USAGE_TIME`
                                  : t`USAGE_DATA`;
                              if (resultNum === null) {
                                return (
                                  <div
                                    className={usageBoxClass}
                                    key={check.attribute}
                                  >
                                    {this.renderUsageCheckUnavailable(
                                      usageClass,
                                      icon,
                                      label,
                                    )}
                                  </div>
                                );
                              }
                              const normalizedCheck = {
                                ...check,
                                value: valueNum,
                                result: resultNum,
                              };
                              return (
                                <div
                                  className={usageBoxClass}
                                  key={check.attribute}
                                >
                                  {renderUsageCheck(
                                    normalizedCheck,
                                    usageClass,
                                    icon,
                                    label,
                                  )}
                                </div>
                              );
                            })}
                          </div>
                          {usageResetTime && (
                            <div className="usage-reset-info">
                              {t`USAGE_LIMITS_RESET_IN`} {usageResetTime}
                            </div>
                          )}
                        </div>
                      )}
                    {warningMessage && (
                      <p className="important">
                        <strong>
                          {this.getWarningMessage(warningMessage)}
                        </strong>
                      </p>
                    )}
                    {statusPage.top_up_enabled !== false &&
                      settings.subscriptions &&
                      (userPlan.is_free || planExhausted) &&
                      showUpgradeBtn && (
                        <p className="usage-upgrade">
                          <button
                            id="plan-upgrade-btn"
                            type="button"
                            className="button full"
                            onClick={this.toggleUpgradePlanModal}
                          >
                            {t`PLAN_UPGRADE_BTN_TXT`}
                          </button>
                        </p>
                      )}
                  </>
                )}
              </div>
            )}
          <div className="inner">
            <div className="main-column">
              <div className="inner">
                {!internetMode &&
                  !planExhausted &&
                  contentArr.map((text) => {
                    if (text !== "")
                      return (
                        <p key={text} className="status-content">
                          {text}
                        </p>
                      );
                    return null;
                  })}
                {Object.keys(userInfo).map((key) => (
                  <p key={key} className="status-content">
                    <label>{user_info[key].text}:</label>
                    <span>{userInfo[key]}</span>
                  </p>
                ))}

                <div className="row logout">
                  <input
                    type="button"
                    className="button full"
                    value={t`LOGOUT`}
                    onClick={
                      rememberMe
                        ? this.toggleModal
                        : () => this.handleLogout(false)
                    }
                  />
                </div>

                {links &&
                  links.map((link) => {
                    if (shouldLinkBeShown(link, isAuthenticated, userData)) {
                      return (
                        <div className="links row" key={link.url}>
                          <Link
                            className="button full status-link"
                            to={link.url.replace("{orgSlug}", orgSlug)}
                          >
                            {getText(link.text, language)}
                          </Link>
                        </div>
                      );
                    }
                    return null;
                  })}
              </div>
            </div>

            <Contact />
          </div>
        </div>

        <div id="sessions" className="flex-column">
          {((activeSessions.length > 0 || pastSessions.length > 0) && (
            <InfinteScroll
              dataLength={pastSessions.length}
              next={this.fetchMoreSessions}
              hasMore={hasMoreSessions}
              loader={this.getSpinner()}
              style={{overflow: false}}
            >
              <>{this.getTable(this.getSessionInfo())}</>
            </InfinteScroll>
          )) ||
            (loadSpinner ? this.getSpinner() : null)}
        </div>

        {/* check to ensure this block of code is executed in root document and not in Iframe */}
        {captivePortalLoginForm && window.top === window.self && (
          <>
            <form
              ref={this.loginFormRef}
              method={captivePortalLoginForm.method || "post"}
              id="cp-login-form"
              action={captivePortalLoginForm.action || ""}
              target={captivePortalSyncAuth ? "_self" : "owisp-auth-iframe"}
              className="hidden"
            >
              <input
                readOnly
                type="text"
                name={captivePortalLoginForm.fields.username || ""}
                value={username}
              />
              <input
                readOnly
                type="text"
                name={captivePortalLoginForm.fields.password || ""}
                value={password}
              />
              {captivePortalLoginForm.additional_fields &&
                captivePortalLoginForm.additional_fields.map((field) => (
                  <input
                    readOnly
                    type="text"
                    name={field.name}
                    value={field.value}
                    key={`input-${field.name}`}
                  />
                ))}
            </form>
            {/* login form is submitted in this Iframe
            onLoad: handles response from captive portal
            */}
            {username && (
              <iframe
                onLoad={this.handleLoginIframe}
                ref={this.loginIframeRef}
                name="owisp-auth-iframe"
                className="hidden"
                title="owisp-auth-iframe"
              />
            )}
          </>
        )}
        {captivePortalLogoutForm && window.top === window.self && (
          <>
            <form
              ref={this.logoutFormRef}
              method={captivePortalLogoutForm.method || "post"}
              id="cp-logout-form"
              action={captivePortalLogoutForm.action || ""}
              target={
                captivePortalSyncAuth ? "_self" : "owisp-auth-logout-iframe"
              }
              className="hidden"
            >
              <input
                readOnly
                type="hidden"
                name={captivePortalLogoutForm.fields.id || ""}
                value={
                  sessionsToLogout.length > 0
                    ? sessionsToLogout[0].session_id
                    : ""
                }
              />
              {captivePortalLogoutForm.additional_fields &&
                captivePortalLogoutForm.additional_fields.map((field) => (
                  <input
                    readOnly
                    type="text"
                    name={field.name}
                    value={field.value}
                    key={`cp-logout-${field.name}`}
                  />
                ))}
            </form>
            <iframe
              onLoad={this.handleLogoutIframe}
              ref={this.logoutIframeRef}
              name="owisp-auth-logout-iframe"
              className="hidden"
              title="owisp-auth-iframe"
            />
          </>
        )}
      </>
    );
  }

  notifyCpLogin = (userData) => {
    // do not send notification if user is not verified yet
    if (userData.is_verified === false) {
      return;
    }
    this.cpLoginToastId = toast.info(t`CP_LOGIN`, {autoClose: 10000});
  };

  dismissCpLogin = () => {
    const {cpLoginToastId} = this;
    if (cpLoginToastId) toast.dismiss(this.cpLoginToastId);
  };
}
Status.contextType = LoadingContext;
Status.defaultProps = {
  authenticate: () => {},
  isAuthenticated: false,
  internetMode: false,
  planExhausted: false,
};
Status.propTypes = {
  authenticate: PropTypes.func,
  statusPage: PropTypes.shape({
    links: PropTypes.arrayOf(
      PropTypes.shape({
        text: PropTypes.object.isRequired,
        url: PropTypes.string.isRequired,
      }),
    ),
    radius_usage_enabled: PropTypes.bool,
    top_up_enabled: PropTypes.bool,
    radial_usage_display: PropTypes.string,
    saml_logout_url: PropTypes.string,
    accounting_swap_octets: PropTypes.bool,
  }).isRequired,
  language: PropTypes.string.isRequired,
  defaultLanguage: PropTypes.string.isRequired,
  orgSlug: PropTypes.string.isRequired,
  orgName: PropTypes.string.isRequired,
  userData: PropTypes.object.isRequired,
  internetMode: PropTypes.bool,
  planExhausted: PropTypes.bool,
  cookies: PropTypes.instanceOf(Cookies).isRequired,
  logout: PropTypes.func.isRequired,
  captivePortalSyncAuth: PropTypes.bool.isRequired,
  captivePortalLoginForm: PropTypes.shape({
    method: PropTypes.string,
    action: PropTypes.string,
    macaddr_param_name: PropTypes.string,
    fields: PropTypes.shape({
      username: PropTypes.string,
      password: PropTypes.string,
    }),
    additional_fields: PropTypes.array,
  }).isRequired,
  captivePortalLogoutForm: PropTypes.shape({
    method: PropTypes.string,
    action: PropTypes.string,
    fields: PropTypes.shape({
      id: PropTypes.string,
    }),
    additional_fields: PropTypes.array,
    logout_by_session: PropTypes.bool.isRequired,
    wait_after: PropTypes.number.isRequired,
  }).isRequired,
  location: PropTypes.shape({
    search: PropTypes.string,
  }).isRequired,
  isAuthenticated: PropTypes.bool,
  settings: PropTypes.shape({
    mobile_phone_verification: PropTypes.bool,
    subscriptions: PropTypes.bool,
    payment_requires_internet: PropTypes.bool,
  }).isRequired,
  setUserData: PropTypes.func.isRequired,
  setInternetMode: PropTypes.func.isRequired,
  setPlanExhausted: PropTypes.func.isRequired,
  setTitle: PropTypes.func.isRequired,
  navigate: PropTypes.func.isRequired,
};
