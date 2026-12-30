/* eslint-disable react/require-default-props */
import {Cookies} from "react-cookie";
import PropTypes from "prop-types";
import React from "react";
import {Link, Navigate} from "react-router-dom";
import {toast} from "react-toastify";
import {msgid, ngettext, t} from "ttag";
import LoadingContext from "../../utils/loading-context";
import Loader from "../../utils/loader";
import Contact from "../contact-box";
import validateToken, {
  handlePaymentAbuseDeactivated,
  handlePaymentStatusUnauthorized,
} from "../../utils/validate-token";
import {sessionStorage} from "../../utils/storage";
import {getPaymentStatus} from "../../utils/get-payment-status";
import handleLogout from "../../utils/handle-logout";
import cancelUpgradePlan from "../../utils/cancel-upgrade-plan";
import getErrorText from "../../utils/get-error-text";
import logError from "../../utils/log-error";
import {storeValue, clearStoredValue} from "../../utils/synced-storage";
import {
  clearPaymentReturnContext,
  gatewayRoute,
  getPaymentLoginUrl,
  getGateways,
  getPaymentRoute,
  isSamePaymentReturnContext,
  paymentReconnectMacKey,
  readPaymentReturnContext,
  requiresInternet,
  selectGateway,
  takePaymentReturnContext,
} from "../../utils/payment";
import routes from "../../constants/routes";
import PaymentGateway from "../payment-gateway";

const getPaymentLookupToken = (orgSlug, userData, cookies) =>
  sessionStorage.getItem(`${orgSlug}_auth_token`) ||
  userData.auth_token ||
  userData.key ||
  cookies.get(`${orgSlug}_auth_token`);

const attemptMessage = (remaining, draft) => {
  if (remaining === 0) {
    return t`You've used all payment attempts for this purchase.`;
  }
  return draft
    ? ngettext(
        msgid`You have ${remaining} payment attempt left, including this one.`,
        `You have ${remaining} payment attempts left, including this one.`,
        remaining,
      )
    : ngettext(
        msgid`You have ${remaining} payment attempt left for this purchase.`,
        `You have ${remaining} payment attempts left for this purchase.`,
        remaining,
      );
};

export default class PaymentStatus extends React.Component {
  constructor(props) {
    super(props);
    this.state = {
      isTokenValid: null,
      gateways: null,
      selectedGateway: null,
      submittingGateway: false,
      gatewayError: false,
      cancellationError: false,
      paymentOutcome: props.userData.payment_outcome || null,
      returnStatusPending: false,
      processingPending: false,
      paymentLoginUrl: null,
      olderReturnRedirect: false,
    };
    this.paymentReturnUrlInput = React.createRef();
    this.isComponentMounted = true;
    this.gatewaySelectionId = 0;
    this.statusRequestId = 0;
    this.statusLoadingOwner = null;
    this.resolvedStatus = null;
    this.wasUpgrade = false;
    this.isOlderPaymentReturn = false;
    this.paymentProceedHandler = this.paymentProceedHandler.bind(this);
    this.copyPaymentReturnUrl = this.copyPaymentReturnUrl.bind(this);
    this.selectGateway = this.selectGateway.bind(this);
    this.proceedWithGateway = this.proceedWithGateway.bind(this);
  }

  async componentDidMount() {
    await this.resolveStatus();
  }

  async resolveStatus(returnedPaymentOutcome) {
    const {
      cookies,
      orgSlug,
      setUserData,
      userData,
      logout,
      language,
      params,
      navigate,
      isAuthenticated,
    } = this.props;
    const getCurrentUserData = () => {
      const {userData: currentUserData} = this.props;
      return currentUserData;
    };
    const updateCurrentUserData = (update) => {
      const currentUserData = getCurrentUserData() || {};
      const nextUserData = update(currentUserData);
      setUserData(nextUserData);
      return nextUserData;
    };
    const {paymentOutcome: currentPaymentOutcome} = this.state;
    const paymentOutcome =
      returnedPaymentOutcome === undefined
        ? currentPaymentOutcome
        : returnedPaymentOutcome;
    const {setLoading} = this.context;
    const loadingOwner = {};
    this.statusLoadingOwner = loadingOwner;
    const releaseLoading = () => {
      setLoading(false, loadingOwner);
      if (this.statusLoadingOwner === loadingOwner) {
        this.statusLoadingOwner = null;
      }
    };
    this.resolvedStatus = params.status;
    this.statusRequestId += 1;
    const requestId = this.statusRequestId;

    setLoading(true, loadingOwner);
    let validationData = userData;
    const isReturn = ["failed", "cancelled", "success", "processing"].includes(
      params.status,
    );
    let expectedStatus = "failed";
    if (params.status === "success") {
      expectedStatus = "success";
    } else if (params.status === "processing") {
      expectedStatus = "processing";
    }
    const paymentToken = getPaymentLookupToken(orgSlug, userData, cookies);
    const authenticatedReturn =
      isAuthenticated !== false && Boolean(paymentToken);
    const context = readPaymentReturnContext(orgSlug);
    const isOlderPaymentReturn = Boolean(
      context?.paymentId &&
      ((context.orderId &&
        userData.order_id &&
        context.orderId !== userData.order_id) ||
        (userData.payment_id && userData.payment_id !== context.paymentId)),
    );
    this.isOlderPaymentReturn = isOlderPaymentReturn;
    this.wasUpgrade = isOlderPaymentReturn
      ? Boolean(context.inUpgrade)
      : Boolean(userData.in_upgrade);
    const currentPaymentId = context?.paymentId || userData.payment_id;
    let outcome =
      !isOlderPaymentReturn &&
      params.status !== "processing" &&
      authenticatedReturn &&
      paymentOutcome?.status === expectedStatus &&
      currentPaymentId &&
      paymentOutcome.payment_id === currentPaymentId
        ? paymentOutcome
        : null;
    if (
      outcome &&
      context?.paymentId &&
      outcome.payment_id !== context.paymentId
    ) {
      outcome = null;
    }
    if (
      outcome &&
      context?.orderId &&
      outcome.order_id &&
      outcome.order_id !== context.orderId
    ) {
      outcome = null;
    }
    if (isReturn && !authenticatedReturn) {
      releaseLoading();
      if (context?.paymentId) {
        handlePaymentStatusUnauthorized(cookies, orgSlug, logout, setUserData);
      }
      this.setState({
        isTokenValid: false,
        returnStatusPending: false,
        processingPending: false,
        ...(context?.paymentId && {
          paymentLoginUrl: getPaymentLoginUrl(orgSlug, params.status),
        }),
      });
      return;
    }
    if (isReturn && !outcome && !context?.paymentId) {
      releaseLoading();
      this.setState({
        returnStatusPending: true,
        processingPending: false,
      });
      return;
    }
    if (
      isReturn &&
      context?.paymentId &&
      (context.orgSlug !== orgSlug ||
        (userData.username && context.username !== userData.username))
    ) {
      clearPaymentReturnContext(orgSlug);
      releaseLoading();
      this.setState({
        returnStatusPending: true,
        processingPending: false,
      });
      return;
    }
    const isCurrentContext = () => {
      const {orgSlug: currentOrg, params: currentParams} = this.props;
      const currentContext = readPaymentReturnContext(orgSlug);
      return (
        this.isComponentMounted &&
        requestId === this.statusRequestId &&
        currentOrg === orgSlug &&
        currentParams.status === params.status &&
        isSamePaymentReturnContext(context, currentContext)
      );
    };
    const isCurrentRequest = () => {
      const {userData: currentUser} = this.props;
      const expectedUsername = userData.username || context?.username;
      const expectedPaymentId = userData.payment_id || context?.paymentId;
      const expectedOrderId = userData.order_id || context?.orderId;
      // A delayed payment response must not update a newer buyer or purchase.
      return (
        isCurrentContext() &&
        (!currentUser.username ||
          !expectedUsername ||
          currentUser.username === expectedUsername) &&
        (!expectedPaymentId ||
          !currentUser.payment_id ||
          currentUser.payment_id === expectedPaymentId) &&
        (!expectedOrderId ||
          !currentUser.order_id ||
          currentUser.order_id === expectedOrderId)
      );
    };
    const leaveOlderFailedReturn = () => {
      const sameOrderAttempt = Boolean(
        context?.orderId &&
        userData.order_id &&
        context.orderId === userData.order_id,
      );
      releaseLoading();
      this.setState({
        paymentOutcome: sameOrderAttempt ? outcome : null,
        isTokenValid: sameOrderAttempt,
        returnStatusPending: false,
        processingPending: false,
        olderReturnRedirect: !sameOrderAttempt,
      });
    };
    if (
      isReturn &&
      !outcome &&
      context &&
      context.paymentId &&
      context.orgSlug === orgSlug &&
      context.username &&
      // External gateways reload the app, so user data may need restoration.
      (!userData.username || context.username === userData.username) &&
      paymentToken
    ) {
      let payment;
      try {
        payment = await getPaymentStatus(
          orgSlug,
          context.paymentId,
          {
            tokenType: "Bearer",
            tokenValue: paymentToken,
          },
          isCurrentRequest,
        );
      } catch (error) {
        if (!isCurrentRequest()) {
          releaseLoading();
          return;
        }
        releaseLoading();
        if (error.response?.data?.code === "payment_abuse_deactivated") {
          handlePaymentAbuseDeactivated(
            error.response.data,
            cookies,
            orgSlug,
            logout,
            setUserData,
          );
          this.setState({isTokenValid: false, returnStatusPending: false});
          navigate(getPaymentLoginUrl(orgSlug, params.status));
          return;
        }
        if (error.response?.status === 401) {
          handlePaymentStatusUnauthorized(
            cookies,
            orgSlug,
            logout,
            setUserData,
          );
          this.setState({
            isTokenValid: false,
            returnStatusPending: false,
            processingPending: false,
          });
          navigate(getPaymentLoginUrl(orgSlug, params.status));
          return;
        }
        this.setState({returnStatusPending: true});
        return;
      }
      if (!isCurrentRequest()) {
        releaseLoading();
        return;
      }
      if (
        payment &&
        ((payment.payment_id && payment.payment_id !== context.paymentId) ||
          (context.orderId &&
            payment.order_id &&
            payment.order_id !== context.orderId))
      ) {
        releaseLoading();
        this.setState({returnStatusPending: true});
        return;
      }
      if (!payment || !["failed", "success"].includes(payment.status)) {
        if (["waiting", "processing"].includes(payment?.status)) {
          releaseLoading();
          if (params.status !== "processing") {
            navigate(`/${orgSlug}/payment/processing`, {replace: true});
            return;
          }
          this.setState({
            returnStatusPending: true,
            processingPending: true,
          });
          return;
        }
        releaseLoading();
        this.setState({
          returnStatusPending: true,
          processingPending: false,
        });
        return;
      }
      payment = {...payment, payment_id: context.paymentId};
      this.wasUpgrade = context.inUpgrade;
      outcome = payment;
      if (isOlderPaymentReturn && payment.status === "failed") {
        leaveOlderFailedReturn();
        return;
      }
      this.setState({
        paymentOutcome: payment,
        returnStatusPending: false,
        processingPending: false,
      });
      if (isOlderPaymentReturn) {
        validationData = {...userData, radius_user_token: undefined};
      } else {
        const {userData: currentUserData} = this.props;
        validationData = {
          ...currentUserData,
          payment_url: null,
          payment_outcome: payment,
          radius_user_token: undefined,
        };
        updateCurrentUserData((latestUserData) => ({
          ...latestUserData,
          ...validationData,
          ...(latestUserData.auth_token && {
            auth_token: latestUserData.auth_token,
          }),
          ...(latestUserData.key && {key: latestUserData.key}),
        }));
      }
      const resolvedStatus =
        payment.status === "failed" && payment.reason === "cancelled"
          ? "cancelled"
          : payment.status;
      if (resolvedStatus !== params.status) {
        releaseLoading();
        navigate(`/${orgSlug}/payment/${resolvedStatus}`);
        return;
      }
    }
    // Token validation can prepare another payment, so resolve cancellation
    // and exhausted orders before asking the backend to refresh the token.
    if (
      !isOlderPaymentReturn &&
      outcome?.status === "failed" &&
      isAuthenticated !== false &&
      (outcome.reason === "cancelled" ||
        outcome.remaining_payment_attempts === 0 ||
        outcome.payment_blocked)
    ) {
      releaseLoading();
      this.setState({isTokenValid: true}, () => this.prepareStatus(outcome));
      return;
    }
    if (params.status === "processing") {
      releaseLoading();
      this.setState({
        returnStatusPending: true,
        processingPending: true,
      });
      return;
    }
    if (params.status === "success") {
      // Payment confirmation does not itself prove the account's current
      // verification or plan state. Force a fresh token response for both.
      validationData = {...validationData, radius_user_token: undefined};
    }
    let validatedUserData;
    const applyValidatedUserData = (data) => {
      if (!isCurrentRequest()) {
        return;
      }
      if (data.response_code !== "AUTH_TOKEN_VALIDATION_SUCCESSFUL") {
        validatedUserData = updateCurrentUserData((currentUserData) => ({
          ...currentUserData,
          ...data,
        }));
        return;
      }
      validatedUserData = updateCurrentUserData((currentUserData) => {
        let refreshedUserData;
        const returnedOrderId = outcome?.order_id || context?.orderId;
        const responseHasDifferentOrder = Boolean(
          returnedOrderId &&
            data.order_id &&
            data.order_id !== returnedOrderId,
        );
        const sameOrderWasFulfilled = Boolean(
          isOlderPaymentReturn &&
            outcome?.status === "success" &&
            !outcome.reconciliation_required &&
            returnedOrderId &&
            currentUserData.order_id === returnedOrderId &&
            !responseHasDifferentOrder,
        );
        if (sameOrderWasFulfilled) {
          // A successful attempt closes its order, including a prepared retry.
          refreshedUserData = {
            ...currentUserData,
            ...data,
            order_id: data.order_id || null,
            payment_id: data.payment_id || null,
            payment_gateway: data.payment_gateway || null,
            payment_url: data.payment_url || null,
            payment_return_url: data.payment_return_url || null,
            payment_requires_internet:
              data.payment_requires_internet ?? null,
            payment_iframe: data.payment_iframe ?? null,
            payment_outcome: outcome,
            in_upgrade: data.in_upgrade ?? false,
            remaining_payment_attempts: data.remaining_payment_attempts,
            payment_blocked: data.payment_blocked,
            payment_warning: data.payment_warning,
            proceedToPayment: data.proceedToPayment,
          };
        } else if (isOlderPaymentReturn && outcome) {
          // An older return must not replace a genuinely separate purchase.
          refreshedUserData = {
            ...currentUserData,
            ...data,
            order_id: currentUserData.order_id,
            payment_id: currentUserData.payment_id,
            payment_gateway: currentUserData.payment_gateway,
            payment_url: currentUserData.payment_url,
            payment_return_url: currentUserData.payment_return_url,
            payment_requires_internet:
              currentUserData.payment_requires_internet,
            payment_iframe: currentUserData.payment_iframe,
            payment_outcome: currentUserData.payment_outcome,
            in_upgrade: currentUserData.in_upgrade,
            remaining_payment_attempts:
              currentUserData.remaining_payment_attempts,
            payment_blocked: currentUserData.payment_blocked,
            payment_warning: currentUserData.payment_warning,
            proceedToPayment: currentUserData.proceedToPayment,
          };
        } else {
          refreshedUserData = {
            ...currentUserData,
            ...data,
            ...(outcome && {payment_outcome: outcome}),
          };
        }
        if (currentUserData.auth_token) {
          refreshedUserData.auth_token = currentUserData.auth_token;
        }
        if (currentUserData.key) {
          refreshedUserData.key = currentUserData.key;
        }
        return refreshedUserData;
      });
    };
    const isTokenValid = await validateToken(
      cookies,
      orgSlug,
      applyValidatedUserData,
      validationData,
      logout,
      language,
      isCurrentRequest,
      getCurrentUserData,
      updateCurrentUserData,
    );
    if (!isCurrentContext()) {
      releaseLoading();
      return;
    }
    releaseLoading();
    if (isTokenValid === false) {
      this.setState({isTokenValid});
      return;
    }
    const {userData: currentUserData} = this.props;
    const restoredUsername =
      validatedUserData?.username ||
      currentUserData.username ||
      userData.username;
    if (context?.username && restoredUsername !== context.username) {
      clearPaymentReturnContext(orgSlug);
      this.setState({
        isTokenValid: true,
        returnStatusPending: true,
        processingPending: false,
      });
      return;
    }
    if (params.status === "success") {
      await this.prepareStatus(outcome);
      this.setState({isTokenValid});
      return;
    }
    this.setState({isTokenValid});
    if (isOlderPaymentReturn) {
      return;
    }
    await this.prepareStatus(outcome);
  }

  componentDidUpdate(prevProps) {
    const {params, userData, orgSlug} = this.props;
    const {isTokenValid, paymentOutcome: currentPaymentOutcome} = this.state;
    if (
      prevProps.params.status === "gateway" &&
      params.status !== "gateway"
    ) {
      this.gatewaySelectionId += 1;
    }
    const nextPaymentOutcome = this.isOlderPaymentReturn
      ? currentPaymentOutcome
      : userData.payment_outcome || currentPaymentOutcome;
    if (
      params.status === prevProps.params.status &&
      nextPaymentOutcome !== currentPaymentOutcome
    ) {
      this.setState({
        paymentOutcome: nextPaymentOutcome,
      });
    }
    // the same instance is reused when navigating between statuses,
    // eg: from gateway selection to draft
    if (params.status !== prevProps.params.status) {
      this.statusRequestId += 1;
      if (
        ["failed", "cancelled", "success", "processing"].includes(params.status)
      ) {
        // A reused component must resolve the new return, not reuse the
        // previous page's validated token as proof of payment.
        const returnContext = readPaymentReturnContext(orgSlug);
        const candidateOutcome =
          userData.payment_outcome !== prevProps.userData.payment_outcome
            ? userData.payment_outcome || null
            : currentPaymentOutcome;
        const paymentOutcome =
          candidateOutcome?.payment_id &&
          (!userData.payment_id ||
            userData.payment_id === candidateOutcome.payment_id) &&
          (!userData.order_id ||
            !candidateOutcome.order_id ||
            userData.order_id === candidateOutcome.order_id) &&
          (!returnContext?.paymentId ||
            returnContext.paymentId === candidateOutcome.payment_id)
            ? candidateOutcome
            : null;
        this.setState(
          {
            isTokenValid: null,
            returnStatusPending: false,
            processingPending: false,
            paymentOutcome,
            olderReturnRedirect: false,
          },
          () => this.resolveStatus(paymentOutcome),
        );
      } else if (isTokenValid) {
        this.prepareStatus();
      } else {
        this.setState({returnStatusPending: false}, () => this.resolveStatus());
      }
    }
  }

  componentWillUnmount() {
    this.isComponentMounted = false;
    this.statusRequestId += 1;
    if (this.statusLoadingOwner !== null) {
      const {setLoading} = this.context;
      setLoading(false, this.statusLoadingOwner);
      this.statusLoadingOwner = null;
    }
    this.gatewaySelectionId += 1;
  }

  captureGatewayRequest() {
    const {orgSlug, userData} = this.props;
    this.gatewaySelectionId += 1;
    const generation = this.gatewaySelectionId;
    const identity = {
      orgSlug,
      username: userData.username,
      orderId: userData.order_id ?? null,
      paymentId: userData.payment_id ?? null,
    };
    return () => {
      const {
        orgSlug: currentOrg,
        params: currentParams,
        userData: currentUserData,
      } = this.props;
      return (
        this.isComponentMounted &&
        currentParams.status === "gateway" &&
        generation === this.gatewaySelectionId &&
        currentOrg === identity.orgSlug &&
        currentUserData.username === identity.username &&
        (currentUserData.order_id ?? null) === identity.orderId &&
        (currentUserData.payment_id ?? null) === identity.paymentId
      );
    };
  }

  async prepareStatus(paymentOutcome) {
    const {
      cookies,
      orgSlug,
      setUserData,
      userData,
      params,
      settings,
      captivePortalSyncAuth,
      navigate,
    } = this.props;
    const {paymentOutcome: currentPaymentOutcome} = this.state;
    const resolvedPaymentOutcome =
      paymentOutcome === undefined ? currentPaymentOutcome : paymentOutcome;
    const {status} = params;
    if (status === "cancelled") {
      if (
        resolvedPaymentOutcome &&
        resolvedPaymentOutcome.remaining_payment_attempts === 0
      ) {
        this.setState({
          paymentOutcome: {...resolvedPaymentOutcome, reason: "exhausted"},
        });
        navigate(`/${orgSlug}/payment/failed`);
        return;
      }
      // Upgrades have a server-side order to cancel and must restore the current plan.
      if (
        userData.in_upgrade ||
        this.wasUpgrade ||
        readPaymentReturnContext(orgSlug)?.inUpgrade
      ) {
        await this.backToStatus();
      } else {
        // Registrations have no upgrade order, so clear the abandoned payment locally.
        // Gateway cancellation keeps the user signed in; the draft and gateway
        // selection pages offer a separate cancel-and-logout action.
        clearStoredValue(`${orgSlug}_proceedToPayment`, cookies);
        clearPaymentReturnContext(orgSlug);
        setUserData({
          ...userData,
          payment_id: null,
          payment_gateway: null,
          payment_url: null,
          payment_return_url: null,
          proceedToPayment: false,
        });
        navigate(`/${orgSlug}/status`);
      }
      return;
    }
    let paymentReturnContext = null;
    if (status === "success") {
      paymentReturnContext = takePaymentReturnContext(orgSlug);
    }
    if (status === "gateway") {
      if (
        this.shouldRedirectToStatus() ||
        getPaymentRoute(orgSlug, userData, settings) !== gatewayRoute(orgSlug)
      ) {
        return;
      }
      await this.loadGateways();
    }
    const {method, is_verified: isVerified} = userData;
    const paymentRequiresInternet = paymentReturnContext
      ? paymentReturnContext.paymentRequiresInternet
      : requiresInternet(userData, settings);
    // Restore captive portal access after payment completes.
    if (
      status === "success" &&
      !(paymentOutcome && paymentOutcome.reconciliation_required) &&
      isVerified === true &&
      (method === "bank_card" ||
        this.wasUpgrade ||
        (paymentReturnContext && paymentReturnContext.inUpgrade))
    ) {
      const inUpgrade = Boolean(
        this.wasUpgrade || paymentReturnContext?.inUpgrade,
      );
      // An offline upgrade must preserve the customer's existing portal session.
      const mustReconnect = Boolean(paymentRequiresInternet);
      const mustLogin =
        !mustReconnect && !inUpgrade && paymentRequiresInternet === false;
      if (!mustReconnect && !mustLogin) {
        sessionStorage.removeItem(paymentReconnectMacKey(orgSlug));
        return;
      }
      const flags = {
        mustLogin,
        mustLogout: mustReconnect,
        repeatLogin: mustReconnect,
      };
      if (mustReconnect && paymentReturnContext?.deviceMac) {
        sessionStorage.setItem(
          paymentReconnectMacKey(orgSlug),
          paymentReturnContext.deviceMac,
        );
      } else {
        sessionStorage.removeItem(paymentReconnectMacKey(orgSlug));
      }
      setUserData({...userData, ...flags});
      // Keep the flags across the page reload of synchronous auth.
      Object.entries(flags).forEach(([key, value]) =>
        storeValue(captivePortalSyncAuth, `${orgSlug}_${key}`, value, cookies),
      );
      clearPaymentReturnContext(orgSlug);
    } else if (
      status === "draft" &&
      // Payment completion needs internet for both new registrations and upgrades
      (userData.in_upgrade || (method === "bank_card" && isVerified === false))
    ) {
      setUserData({
        ...userData,
        mustLogin: paymentRequiresInternet ? true : undefined,
      });
    }
  }

  async loadGateways() {
    const {orgSlug, language, userData} = this.props;
    const isCurrent = this.captureGatewayRequest();
    const authToken = userData.auth_token || userData.key;
    this.setState({
      gateways: null,
      selectedGateway: null,
      submittingGateway: false,
      gatewayError: false,
    });
    try {
      const response = await getGateways(
        orgSlug,
        userData.payment_id,
        authToken,
        language,
      );
      if (!isCurrent()) {
        return;
      }
      const {gateways = [], ...paymentData} = response || {};
      const paymentFields = [
        "payment_id",
        "order_id",
        "payment_gateway",
        "payment_url",
        "payment_requires_internet",
        "remaining_payment_attempts",
        "payment_warning",
      ];
      const {setUserData, userData: currentUserData} = this.props;
      const paymentDataChanged = paymentFields.some(
        (key) =>
          Object.prototype.hasOwnProperty.call(paymentData, key) &&
          paymentData[key] !== currentUserData[key],
      );
      if (paymentDataChanged) {
        setUserData({...currentUserData, ...paymentData});
      }
      this.setState({
        gateways,
        selectedGateway: paymentData.payment_gateway || null,
      });
    } catch (error) {
      if (!isCurrent()) {
        return;
      }
      logError(error, "Unable to fetch payment gateways");
      if (error.response?.data?.code === "payment_blocked") {
        const {setUserData, userData: currentUserData} = this.props;
        setUserData({
          ...currentUserData,
          ...error.response.data,
          payment_blocked: true,
          payment_url: null,
        });
        toast.error(getErrorText(error));
      }
      this.setState({gatewayError: true});
    }
  }

  selectGateway(gateway) {
    this.setState({selectedGateway: gateway});
  }

  async proceedWithGateway() {
    const {selectedGateway, submittingGateway} = this.state;
    const {orgSlug, userData, settings, language, setUserData, navigate} =
      this.props;
    if (!selectedGateway || submittingGateway) {
      return;
    }
    const isCurrent = this.captureGatewayRequest();
    this.setState({submittingGateway: true, gatewayError: false});
    try {
      const response = await selectGateway(
        orgSlug,
        userData.payment_id,
        selectedGateway,
        userData.auth_token || userData.key,
        language,
      );
      if (!isCurrent()) {
        return;
      }
      const {userData: currentUserData} = this.props;
      const nextUserData = {
        ...currentUserData,
        payment_warning: undefined,
        ...response,
      };
      setUserData(nextUserData);
      navigate(getPaymentRoute(orgSlug, nextUserData, settings));
    } catch (error) {
      if (!isCurrent()) {
        return;
      }
      logError(error, "Unable to select payment gateway");
      if (error.response?.data?.code === "payment_blocked") {
        const {userData: currentUserData} = this.props;
        setUserData({
          ...currentUserData,
          ...error.response.data,
          payment_blocked: true,
          payment_url: null,
        });
        toast.error(getErrorText(error));
      }
      this.setState({gatewayError: true});
    } finally {
      if (isCurrent()) {
        this.setState({submittingGateway: false});
      }
    }
  }

  // Abandon upgrade: cancel order, clear flags, reconnect under current plan
  backToStatus = async () => {
    this.gatewaySelectionId += 1;
    const {
      orgSlug,
      navigate,
      setUserData,
      userData,
      language,
      cookies,
      params,
      settings,
      logout,
    } = this.props;
    const returnContext = readPaymentReturnContext(orgSlug);
    const {paymentOutcome} = this.state;
    const closedOrder =
      paymentOutcome?.remaining_payment_attempts === 0 ||
      userData.remaining_payment_attempts === 0;
    const orderId =
      paymentOutcome?.order_id || returnContext?.orderId || userData.order_id;
    const paymentId =
      paymentOutcome?.payment_id ||
      returnContext?.paymentId ||
      userData.payment_id;
    const username = userData.username || returnContext?.username;
    const isCurrentPurchase = () => {
      const {orgSlug: currentOrg, userData: currentUserData} = this.props;
      const currentContext = readPaymentReturnContext(orgSlug);
      const currentUsername =
        currentUserData.username || currentContext?.username;
      const currentOrderId =
        currentUserData.order_id || currentContext?.orderId;
      const currentPaymentId =
        currentUserData.payment_id || currentContext?.paymentId;
      const matchingOrder =
        Boolean(orderId && currentOrderId) && orderId === currentOrderId;
      const matchingPayment =
        Boolean(paymentId && currentPaymentId) &&
        paymentId === currentPaymentId;
      const orderConflict =
        Boolean(orderId && currentOrderId) && orderId !== currentOrderId;
      const purchaseMatches =
        !orderId && !paymentId ? true : matchingOrder || matchingPayment;
      // Cancellation can finish late, so apply its result only to the same
      // mounted organization, buyer, and purchase that started it.
      return (
        this.isComponentMounted &&
        currentOrg === orgSlug &&
        isSamePaymentReturnContext(returnContext, currentContext) &&
        (!username || currentUsername === username) &&
        !orderConflict &&
        purchaseMatches
      );
    };
    const responseMatchesPurchase = (data) => {
      if (!data) {
        return true;
      }
      if (username && data.username && data.username !== username) {
        return false;
      }
      return true;
    };
    if (
      this.isOlderPaymentReturn &&
      orderId &&
      userData.order_id &&
      orderId !== userData.order_id
    ) {
      navigate(`/${orgSlug}/status`);
      return;
    }
    if (!isCurrentPurchase()) {
      return;
    }
    if (params.status === "cancelled" && this.isComponentMounted) {
      this.setState({cancellationError: false});
    }
    let response;
    try {
      if (closedOrder) {
        // A closed upgrade needs no cancellation, but the current token may
        // describe a different pending purchase or the restored plan.
        const valid = await validateToken(
          cookies,
          orgSlug,
          (data) => {
            response = data;
          },
          {...userData, radius_user_token: undefined},
          logout,
          language,
          isCurrentPurchase,
        );
        if (
          !valid ||
          !isCurrentPurchase() ||
          !responseMatchesPurchase(response)
        ) {
          if (!valid && isCurrentPurchase()) {
            toast.error(t`ERR_OCCUR`);
          }
          return;
        }
      } else {
        response = await cancelUpgradePlan(
          orgSlug,
          sessionStorage.getItem(`${orgSlug}_auth_token`) ||
            userData.auth_token ||
            userData.key ||
            cookies.get(`${orgSlug}_auth_token`),
          language,
          ...(orderId ? [orderId] : []),
        );
        if (!isCurrentPurchase() || !responseMatchesPurchase(response)) {
          return;
        }
      }
    } catch (error) {
      if (!isCurrentPurchase()) {
        return;
      }
      // The API replies 404 when there is no pending upgrade order left to
      // cancel, which is a no-op for the user rather than an error. A 404
      // from our own server carries response_code NOT_FOUND and means the
      // org slug is unknown, so keep surfacing that one.
      const noPendingOrder =
        error.response &&
        error.response.status === 404 &&
        (error.response.data || {}).response_code !== "NOT_FOUND";
      if (!noPendingOrder) {
        toast.error(t`ERR_OCCUR`);
        logError(error, "Error while cancelling plan upgrade");
        const {params: currentParams} = this.props;
        if (currentParams.status === "cancelled" && this.isComponentMounted) {
          this.setState({cancellationError: true});
        }
        if (this.isComponentMounted) {
          this.setState({submittingGateway: false});
        }
        return;
      }
      let refreshedUserData;
      let refreshed = false;
      try {
        const {userData: latestUserData} = this.props;
        refreshed = await validateToken(
          cookies,
          orgSlug,
          (data) => {
            refreshedUserData = data;
          },
          {...latestUserData, radius_user_token: undefined},
          logout,
          language,
          isCurrentPurchase,
          () => {
            const {userData: currentUserData} = this.props;
            return currentUserData;
          },
        );
      } catch {
        refreshed = false;
      }
      if (
        !refreshed ||
        !isCurrentPurchase() ||
        !responseMatchesPurchase(refreshedUserData)
      ) {
        if (isCurrentPurchase() && this.isComponentMounted) {
          this.setState({
            returnStatusPending: true,
            processingPending: false,
          });
        }
        return;
      }
      response = refreshedUserData;
    }
    if (!isCurrentPurchase()) {
      return;
    }
    const {userData: currentUserData} = this.props;
    // An unselected or offline gateway cannot have initiated payment login.
    let paymentRequiresInternet;
    if (userData.payment_requires_internet !== undefined) {
      paymentRequiresInternet = userData.payment_requires_internet;
    } else if (returnContext?.paymentRequiresInternet !== undefined) {
      paymentRequiresInternet = returnContext.paymentRequiresInternet;
    } else {
      paymentRequiresInternet = Boolean(settings.payment_requires_internet);
    }
    const noPaymentLogin =
      paymentRequiresInternet === null || paymentRequiresInternet === false;
    const responseHasSeparatePendingOrder = Boolean(
      response?.order_id &&
        (response.payment_id || response.payment_url) &&
        (!orderId || response.order_id !== orderId),
    );
    if (noPaymentLogin) {
      [
        "mustLogin",
        "mustLogout",
        "repeatLogin",
        "captivePortalLogoutOnly",
      ].forEach((key) => clearStoredValue(`${orgSlug}_${key}`, cookies));
    }
    clearStoredValue(`${orgSlug}_proceedToPayment`, cookies);
    clearPaymentReturnContext(orgSlug);
    setUserData({
      ...currentUserData,
      ...response,
      in_upgrade:
        response?.in_upgrade ??
        (responseHasSeparatePendingOrder ? currentUserData.in_upgrade : false),
      ...(paymentOutcome &&
        !responseHasSeparatePendingOrder && {payment_outcome: undefined}),
      proceedToPayment: responseHasSeparatePendingOrder
        ? response?.proceedToPayment ?? currentUserData.proceedToPayment
        : false,
      ...(!responseHasSeparatePendingOrder && {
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
      }),
      mustLogin: undefined,
      mustLogout: noPaymentLogin ? undefined : true,
      captivePortalLogoutOnly: noPaymentLogin ? undefined : true,
      ...(noPaymentLogin && {repeatLogin: undefined}),
    });
    navigate(`/${orgSlug}/status`);
  };

  logout = () => {
    this.gatewaySelectionId += 1;
    const {logout, cookies, orgSlug, setUserData, userData, navigate} =
      this.props;
    const redirectToStatus = (statusUrl = `/${orgSlug}/status`) =>
      navigate(statusUrl);
    handleLogout(
      logout,
      cookies,
      orgSlug,
      setUserData,
      userData,
      false,
      redirectToStatus,
    );
  };

  // Whether the page was likely opened by mistake.
  shouldRedirectToStatus() {
    const {params, isAuthenticated, userData} = this.props;
    const {orgSlug} = this.props;
    const {status} = params;
    const {method, is_verified: isVerified, in_upgrade: inUpgrade} = userData;
    const {isTokenValid, paymentOutcome} = this.state;
    const failedUpgrade =
      status === "failed" && paymentOutcome && this.wasUpgrade;
    const reconciliation =
      status === "success" && paymentOutcome?.reconciliation_required;
    const processingReturn =
      status === "processing" &&
      Boolean(readPaymentReturnContext(orgSlug)?.paymentId);
    // Upgraders retain their existing registration state; bypass bank-card redirect guards
    return (
      !routes.paymentStatus.statuses.includes(status) ||
      (!inUpgrade &&
        !failedUpgrade &&
        !reconciliation &&
        !processingReturn &&
        method &&
        method !== "bank_card") ||
      (isAuthenticated === false && status !== "draft") ||
      (!inUpgrade &&
        !failedUpgrade &&
        ["failed", "draft", "gateway"].includes(status) &&
        isVerified === true) ||
      (status === "success" && !reconciliation && isVerified === false) ||
      isTokenValid === false
    );
  }

  render() {
    const {orgSlug, params, userData, isAuthenticated} = this.props;
    const {status} = params;
    const {is_verified: isVerified, in_upgrade: inUpgrade} = userData;
    const redirectToStatus = () => <Navigate to={`/${orgSlug}/status`} />;
    const {
      isTokenValid,
      cancellationError,
      paymentOutcome,
      returnStatusPending,
      processingPending,
      paymentLoginUrl,
      olderReturnRedirect,
    } = this.state;
    const isFailedUpgrade =
      status === "failed" &&
      Boolean(inUpgrade || (this.wasUpgrade && paymentOutcome));
    const isDraftUpgrade = Boolean(inUpgrade) && status === "draft";

    if (paymentLoginUrl) {
      return <Navigate to={paymentLoginUrl} replace />;
    }
    if (olderReturnRedirect) {
      return <Navigate to={`/${orgSlug}/status`} replace />;
    }
    if (
      this.isOlderPaymentReturn &&
      paymentOutcome?.status === "failed" &&
      ["failed", "cancelled", "success"].includes(status) &&
      isTokenValid === true
    ) {
      return this.renderFailed(Boolean(inUpgrade || this.wasUpgrade));
    }
    if (returnStatusPending) {
      const hasReturnLookup = Boolean(
        readPaymentReturnContext(orgSlug)?.paymentId,
      );
      return (
        <div className="container content">
          <p>
            {processingPending
              ? t`Your payment is being processed. Please check again.`
              : t`Your payment status is not available yet. Please check again.`}
          </p>
          {hasReturnLookup ? (
            <button
              type="button"
              onClick={() => {
                this.resolveStatus(null);
              }}
            >
              {t`Check payment status`}
            </button>
          ) : (
            <Link className="button full" to={`/${orgSlug}/status`}>
              {t`PAY_GO_BACK_BTN`}
            </Link>
          )}
        </div>
      );
    }
    if (
      ["failed", "cancelled", "success"].includes(status) &&
      this.resolvedStatus !== status
    ) {
      return <Loader />;
    }
    if (status === "success" && isTokenValid === null) {
      return <Loader />;
    }
    if (status === "success" && paymentOutcome?.status !== "success") {
      return <Loader />;
    }

    if (status === "cancelled") {
      if (isAuthenticated === false || isTokenValid === false) {
        return redirectToStatus();
      }
      return cancellationError ? this.renderDraft(true) : <Loader />;
    }

    if (this.shouldRedirectToStatus()) {
      return redirectToStatus();
    }

    if (isTokenValid === null) {
      return <Loader />;
    }

    if (status === "gateway") {
      return this.renderGateway();
    }

    // draft case
    if (status === "draft") {
      return this.renderDraft(isDraftUpgrade);
    }

    // success case
    if (
      isTokenValid === true &&
      status === "success" &&
      paymentOutcome &&
      paymentOutcome.reconciliation_required
    ) {
      return (
        <div className="container content">{t`Your payment was received and requires review. Please contact support.`}</div>
      );
    }
    if (isTokenValid === true && status === "success" && isVerified === true) {
      toast.success(t`PAY_SUCCESS`);
      return redirectToStatus();
    }

    return this.renderFailed(isFailedUpgrade);
  }

  renderGateway() {
    const {gateways, selectedGateway, submittingGateway, gatewayError} =
      this.state;
    const {orgSlug, userData, settings} = this.props;
    const route = getPaymentRoute(orgSlug, userData, settings);
    if (route !== gatewayRoute(orgSlug)) {
      return <Navigate to={route} />;
    }
    if (gateways === null && !gatewayError) {
      return <Loader />;
    }
    const isUpgrade = Boolean(userData.in_upgrade);
    return (
      <PaymentGateway
        gateways={gateways || []}
        selected={selectedGateway}
        submitting={submittingGateway}
        error={gatewayError}
        onSelect={this.selectGateway}
        onProceed={this.proceedWithGateway}
        onCancel={isUpgrade ? this.backToStatus : this.logout}
        cancelLabel={isUpgrade ? t`PAY_GO_BACK_BTN` : t`PAY_GIVE_UP_BTN`}
        onRetry={() => this.loadGateways()}
      />
    );
  }

  paymentProceedHandler() {
    const {
      authenticate,
      setUserData,
      userData,
      settings,
      cookies,
      orgSlug,
      captivePortalSyncAuth,
    } = this.props;
    if (userData.payment_blocked || userData.remaining_payment_attempts === 0) {
      return;
    }
    // Payment gateway may require internet access.
    // Since, captive portal login is handled by the Status component,
    // the user is navigated to the "/status" for captive portal login
    // which then redirects the user to the payment gateway.
    if (requiresInternet(userData, settings)) {
      setUserData({
        ...userData,
        mustLogin: true,
        proceedToPayment: true,
      });
      // Persist so it survives page reload during sync captive portal auth
      storeValue(captivePortalSyncAuth, `${orgSlug}_mustLogin`, true, cookies);
      storeValue(
        captivePortalSyncAuth,
        `${orgSlug}_proceedToPayment`,
        true,
        cookies,
      );
    }
    authenticate(true);
  }

  getProceedUrl() {
    const {orgSlug, settings, userData} = this.props;
    return requiresInternet(userData, settings)
      ? `/${orgSlug}/status`
      : `/${orgSlug}/payment/process`;
  }

  // Selects the visible return URL for the legacy copy fallback.
  selectPaymentReturnUrl() {
    const input = this.paymentReturnUrlInput.current;
    if (!input) {
      return false;
    }
    input.focus();
    input.select();
    return true;
  }

  /**
   * Copies the return URL with the Clipboard API or a selected-input fallback.
   */
  async copyPaymentReturnUrl() {
    const {userData} = this.props;
    const {payment_return_url: paymentReturnUrl} = userData;
    if (!paymentReturnUrl) {
      return;
    }
    let error;
    if (
      typeof navigator !== "undefined" &&
      navigator.clipboard &&
      typeof navigator.clipboard.writeText === "function"
    ) {
      try {
        await navigator.clipboard.writeText(paymentReturnUrl);
        toast.success(t`PAY_LINK_COPIED`, {autoClose: 3000});
        return;
      } catch (clipboardError) {
        error = clipboardError;
      }
    }

    // Select the visible URL before using the legacy document copy fallback.
    try {
      if (
        this.selectPaymentReturnUrl() &&
        typeof document !== "undefined" &&
        typeof document.execCommand === "function" &&
        document.execCommand("copy")
      ) {
        toast.success(t`PAY_LINK_COPIED`, {autoClose: 3000});
        return;
      }
    } catch (fallbackError) {
      error = fallbackError;
    }

    toast.error(t`PAY_LINK_COPY_FAIL`);
    logError(
      error || new Error("Payment link copy fallback failed"),
      "Unable to copy payment link",
    );
  }

  renderDraft(isDraftUpgrade = false) {
    const {page, userData} = this.props;
    const {timeout, max_attempts: maxAttempts} = page;
    const {payment_return_url: paymentReturnUrl} = userData;
    const remaining = userData.remaining_payment_attempts;
    const blocked = userData.payment_blocked || remaining === 0;
    const payProceedUrl = this.getProceedUrl();

    return (
      <div className="container content">
        <div className="inner">
          <div className="main-column single">
            <div className="inner">
              <h2 className="row">{t`PAY_REQ`}</h2>

              {paymentReturnUrl && !blocked && (
                <>
                  <div
                    id="payment-link-help"
                    className="row payment-instructions"
                    dangerouslySetInnerHTML={{
                      __html: t`PAY_LINK_INTRO${timeout}`,
                    }}
                  />

                  <div className="row payment-link">
                    <div className="payment-link-control">
                      <input
                        id="payment-link"
                        ref={this.paymentReturnUrlInput}
                        className="input payment-link-input"
                        type="text"
                        value={paymentReturnUrl}
                        readOnly
                        title={t`PAY_LINK_COPY_HINT`}
                        aria-label={t`PAY_LINK_LBL`}
                        aria-describedby="payment-link-help"
                        onClick={this.copyPaymentReturnUrl}
                      />
                      <button
                        type="button"
                        className="button partial payment-link-copy"
                        aria-label={t`PAY_LINK_COPY_BTN`}
                        onClick={this.copyPaymentReturnUrl}
                      >
                        <span
                          className="payment-link-copy-icon"
                          aria-hidden="true"
                        />
                        <span className="payment-link-copy-label">
                          {t`PAY_LINK_COPY_BTN`}
                        </span>
                      </button>
                    </div>
                  </div>
                </>
              )}

              {/* Older API responses omit this count, so keep the configured retry guidance. */}
              {remaining === undefined || remaining === null ? (
                <div
                  className="row payment-instructions"
                  dangerouslySetInnerHTML={{
                    __html: t`PAY_RETRY_LIMIT${maxAttempts}`,
                  }}
                />
              ) : (
                <div className="row payment-instructions">
                  {attemptMessage(remaining, true)}
                </div>
              )}
              {this.renderPaymentWarning(userData)}
              {userData.payment_blocked && (
                <div className="row">{t`Payments are temporarily unavailable. Please try again later.`}</div>
              )}

              {!blocked && (
                <div className="row">
                  <Link
                    className="button full"
                    to={payProceedUrl}
                    onClick={this.paymentProceedHandler}
                  >
                    {t`PAY_PROC_BTN`}
                  </Link>
                </div>
              )}

              <div className="row">
                <button
                  type="button"
                  className="button full"
                  onClick={isDraftUpgrade ? this.backToStatus : this.logout}
                >
                  {isDraftUpgrade ? t`PAY_GO_BACK_BTN` : t`PAY_GIVE_UP_BTN`}
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  renderFailed(isFailedUpgrade = false) {
    const {orgSlug, userData, settings} = this.props;
    // User might have exhausted the temporary session quota while completing
    // the payment. Thus, we need to login them back in the captive portal
    // before directing them to the payment gateway.
    const paymentRoute = getPaymentRoute(orgSlug, userData, settings);
    let retryUrl = `/${orgSlug}/payment/draft`;
    if (paymentRoute === gatewayRoute(orgSlug)) {
      retryUrl = paymentRoute;
    } else if (isFailedUpgrade) {
      retryUrl = this.getProceedUrl();
    }
    // No retry when upgrade payment attempts exhausted (no payment_url)
    const {paymentOutcome} = this.state;
    const returnContext = readPaymentReturnContext(orgSlug);
    const orderIds = [
      paymentOutcome?.order_id,
      userData.order_id,
      returnContext?.orderId,
    ].filter(Boolean);
    const hasOrderConflict = orderIds.some(
      (orderId) => orderId !== orderIds[0],
    );
    const returnedOrderId = paymentOutcome?.order_id;
    const currentOrderId = userData.order_id || returnContext?.orderId;
    const hasCommonOrder =
      returnedOrderId &&
      currentOrderId &&
      returnedOrderId === currentOrderId &&
      !hasOrderConflict;
    let remaining = paymentOutcome
      ? paymentOutcome.remaining_payment_attempts
      : userData.remaining_payment_attempts;
    if (this.isOlderPaymentReturn && hasCommonOrder) {
      remaining =
        userData.remaining_payment_attempts === 0 ||
        paymentOutcome?.remaining_payment_attempts === 0
          ? 0
          : userData.remaining_payment_attempts ??
            paymentOutcome?.remaining_payment_attempts;
    }
    const currentPaymentId = userData.payment_id || returnContext?.paymentId;
    const matchingPurchase =
      !paymentOutcome ||
      (!hasOrderConflict &&
        (hasCommonOrder ||
          ((!returnContext?.paymentId ||
            returnContext.paymentId === paymentOutcome.payment_id) &&
            currentPaymentId === paymentOutcome.payment_id)));
    const paymentBlocked = Boolean(
      userData.payment_blocked ||
      (matchingPurchase && paymentOutcome?.payment_blocked),
    );
    const showRetry =
      !paymentBlocked &&
      remaining !== 0 &&
      matchingPurchase &&
      (!this.isOlderPaymentReturn ||
        (hasCommonOrder && Boolean(userData.payment_url))) &&
      (paymentOutcome
        ? Boolean(userData.payment_url)
        : !isFailedUpgrade || Boolean(userData.payment_url));
    const visibleRemaining = matchingPurchase ? remaining : undefined;
    // Only re-run the captive portal login when internet is actually required;
    // otherwise the retry is a plain navigation to the payment gateway.
    const needsPortalLogin =
      isFailedUpgrade && requiresInternet(userData, settings);
    // failed payment case
    return (
      <div className="container content">
        <div className="inner">
          <div className="main-column">
            <div className="inner">
              <h2 className="row payment-status-row-1">{t`PAY_FAIL`}</h2>
              <div className="row payment-status-row-2">{t`PAY_SUB_H`}</div>
              {visibleRemaining !== undefined && visibleRemaining !== null && (
                <div className="row">
                  {attemptMessage(visibleRemaining, false)}
                </div>
              )}
              {paymentBlocked && (
                <div className="row">{t`Payments are temporarily unavailable. Please try again later.`}</div>
              )}
              {paymentOutcome &&
                !showRetry &&
                !paymentBlocked &&
                remaining !== 0 && (
                  <div className="row">{t`We couldn't prepare another payment. Please try again later or contact support.`}</div>
                )}
              {showRetry && this.renderPaymentWarning(userData)}
              {showRetry && (
                <div className="row payment-status-row-3">
                  <Link
                    className="button full"
                    to={retryUrl}
                    onClick={
                      needsPortalLogin ? this.paymentProceedHandler : undefined
                    }
                  >
                    {t`PAY_TRY_AGAIN_BTN`}
                  </Link>
                </div>
              )}

              <div className="row payment-status-row-4">
                <p>{t`PAY_GIVE_UP_TXT`}</p>
                <button
                  type="button"
                  className="button full"
                  onClick={isFailedUpgrade ? this.backToStatus : this.logout}
                >
                  {isFailedUpgrade ? t`PAY_GO_BACK_BTN` : t`PAY_GIVE_UP_BTN`}
                </button>
              </div>
            </div>
          </div>

          <Contact />
        </div>
      </div>
    );
  }

  // eslint-disable-next-line class-methods-use-this
  renderPaymentWarning(userData) {
    if (userData.payment_warning) {
      return (
        <div className="row">{t`Further unsuccessful payments may restrict your access to this service.`}</div>
      );
    }
    return null;
  }
}
PaymentStatus.contextType = LoadingContext;
PaymentStatus.propTypes = {
  language: PropTypes.string,
  orgSlug: PropTypes.string,
  userData: PropTypes.object.isRequired,
  setUserData: PropTypes.func.isRequired,
  isAuthenticated: PropTypes.bool,
  captivePortalSyncAuth: PropTypes.bool,
  authenticate: PropTypes.func.isRequired,
  page: PropTypes.shape({
    timeout: PropTypes.number.isRequired,
    max_attempts: PropTypes.number.isRequired,
  }).isRequired,
  logout: PropTypes.func.isRequired,
  cookies: PropTypes.instanceOf(Cookies).isRequired,
  settings: PropTypes.shape({
    payment_requires_internet: PropTypes.bool,
    captive_portal_supports_coa: PropTypes.bool,
  }).isRequired,
  params: PropTypes.shape({
    status: PropTypes.string,
  }).isRequired,
  navigate: PropTypes.func.isRequired,
};
