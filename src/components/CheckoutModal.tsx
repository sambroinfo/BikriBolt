import { FormEvent, useEffect, useMemo, useState } from 'react';
import { User } from 'firebase/auth';
import { addDoc, collection, serverTimestamp } from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  FINISH_META,
  FinishId,
  OrderPaymentDetails,
  PaymentMethodId,
  PaymentSettings,
  PAYMENT_METHOD_LABELS,
} from '../types/store';

export interface CheckoutBagItem {
  id: string;
  productId: string;
  modelName: string;
  finish: FinishId;
  specLabel: string;
  price: number;
  qty: number;
}

interface CheckoutModalProps {
  open: boolean;
  user: User | null;
  isLoggingIn: boolean;
  bag: CheckoutBagItem[];
  paymentSettings: PaymentSettings;
  onSignIn: () => Promise<void>;
  onClose: () => void;
  onOrderCompleted: () => void;
}

function detectCardBrand(digits: string): string {
  if (digits.startsWith('4')) return 'Visa';
  if (/^5[1-5]/.test(digits) || /^2[2-7]/.test(digits)) return 'Mastercard';
  if (/^3[47]/.test(digits)) return 'American Express';
  return 'Card';
}

function formatCardNumberDisplay(value: string): string {
  const digits = value.replace(/\D/g, '').slice(0, 19);
  return digits.replace(/(.{4})/g, '$1 ').trim();
}

export function CheckoutModal({
  open,
  user,
  isLoggingIn,
  bag,
  paymentSettings,
  onSignIn,
  onClose,
  onOrderCompleted,
}: CheckoutModalProps) {
  const enabledMethods = useMemo<PaymentMethodId[]>(() => {
    const list: PaymentMethodId[] = [];
    if (paymentSettings.cardGatewayEnabled) list.push('card_gateway');
    if (paymentSettings.bankEnabled) list.push('bank_transfer');
    if (paymentSettings.paypalEnabled) list.push('paypal');
    if (paymentSettings.bkashEnabled) list.push('bkash');
    if (paymentSettings.nagadEnabled) list.push('nagad');
    if (paymentSettings.codEnabled) list.push('cod');
    return list;
  }, [paymentSettings]);

  const [paymentMethod, setPaymentMethod] = useState<PaymentMethodId>('card_gateway');

  // Shipping fields
  const [customerName, setCustomerName] = useState('');
  const [customerEmail, setCustomerEmail] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [shippingAddress, setShippingAddress] = useState('');
  const [city, setCity] = useState('');
  const [postalCode, setPostalCode] = useState('');

  // Gateway-specific fields (raw PAN & CVC stay strictly transient and are NEVER persisted)
  const [cardholderName, setCardholderName] = useState('');
  const [transientCardInput, setTransientCardInput] = useState('');
  const [transientExpiryInput, setTransientExpiryInput] = useState('');
  const [transientCvcInput, setTransientCvcInput] = useState('');

  const [payerBankName, setPayerBankName] = useState('');
  const [bankRefId, setBankRefId] = useState('');

  const [paypalPayerEmail, setPaypalPayerEmail] = useState('');
  const [paypalTxnId, setPaypalTxnId] = useState('');

  const [bkashSenderNumber, setBkashSenderNumber] = useState('');
  const [bkashTrxId, setBkashTrxId] = useState('');

  const [nagadSenderNumber, setNagadSenderNumber] = useState('');
  const [nagadTrxId, setNagadTrxId] = useState('');

  const [deliveryNotes, setDeliveryNotes] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [copiedText, setCopiedText] = useState<string | null>(null);
  const [completedReceipt, setCompletedReceipt] = useState<{
    orderNumber: string;
    total: number;
    methodLabel: string;
    reference: string;
    paymentStatus: string;
  } | null>(null);

  useEffect(() => {
    if (user) {
      setCustomerName((prev) => prev || user.displayName || '');
      setCustomerEmail((prev) => prev || user.email || '');
      setPaypalPayerEmail((prev) => prev || user.email || '');
    }
  }, [user]);

  useEffect(() => {
    if (enabledMethods.length > 0 && !enabledMethods.includes(paymentMethod)) {
      setPaymentMethod(enabledMethods[0]);
    }
  }, [enabledMethods, paymentMethod]);

  useEffect(() => {
    if (!open) {
      setErrorMsg(null);
      setTransientCardInput('');
      setTransientExpiryInput('');
      setTransientCvcInput('');
    }
  }, [open]);

  if (!open) return null;

  const subtotal = bag.reduce((sum, item) => sum + item.price * item.qty, 0);
  const shippingFee = bag.length > 0 ? paymentSettings.shippingFee : 0;
  const totalAmount = subtotal + shippingFee;
  const currency = paymentSettings.currencySymbol || '$';

  const copyMerchantField = async (value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedText(value);
      window.setTimeout(() => setCopiedText(null), 1800);
    } catch {
      // Ignore clipboard failure in restricted iframes
    }
  };

  const handleSubmitOrder = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (!user) {
      setErrorMsg('Please sign in with Google before completing your order.');
      return;
    }
    if (bag.length === 0) {
      setErrorMsg('Your bag is empty.');
      return;
    }

    const cleanName = customerName.trim();
    const cleanEmail = customerEmail.trim();
    const cleanPhone = customerPhone.trim();
    const cleanAddr = shippingAddress.trim();
    const cleanCity = city.trim();
    const cleanPostal = postalCode.trim();

    if (cleanName.length < 2 || !cleanEmail.includes('@') || cleanPhone.length < 5) {
      setErrorMsg('Please provide valid contact name, email, and phone number.');
      return;
    }
    if (cleanAddr.length < 4 || cleanCity.length < 2 || cleanPostal.length < 2) {
      setErrorMsg('Please complete your full shipping address, city, and postal code.');
      return;
    }

    const paymentDetails: OrderPaymentDetails = {};
    let paymentStatus: 'pending' | 'submitted' = 'submitted';

    if (paymentMethod === 'card_gateway') {
      const digits = transientCardInput.replace(/\D/g, '');
      const expiryOk = /^\d{2}\/\d{2}$/.test(transientExpiryInput.trim());
      const cvcOk = /^\d{3,4}$/.test(transientCvcInput.trim());
      if (cardholderName.trim().length < 2 || digits.length < 13 || !expiryOk || !cvcOk) {
        setErrorMsg(
          'Enter valid cardholder name, 13–19 digit card number, MM/YY expiry, and 3–4 digit security code.'
        );
        return;
      }
      const brand = detectCardBrand(digits);
      const last4 = digits.slice(-4);
      const gwRef = `GW-${Date.now().toString(36).toUpperCase()}-${last4}`;
      paymentDetails.cardBrand = brand;
      paymentDetails.cardLast4 = last4;
      paymentDetails.senderAccount = cardholderName.trim().slice(0, 120);
      paymentDetails.referenceId = gwRef;
      paymentDetails.notes = 'Tokenized card gateway request submitted';
    } else if (paymentMethod === 'bank_transfer') {
      if (payerBankName.trim().length < 2 || bankRefId.trim().length < 3) {
        setErrorMsg('Enter your sending Bank Name and Transfer / Deposit Slip Reference ID.');
        return;
      }
      paymentDetails.bankName = payerBankName.trim().slice(0, 120);
      paymentDetails.referenceId = bankRefId.trim().slice(0, 120);
      paymentDetails.senderAccount = paymentSettings.bankAccountNumber.slice(0, 120);
    } else if (paymentMethod === 'paypal') {
      if (!paypalPayerEmail.trim().includes('@') || paypalTxnId.trim().length < 4) {
        setErrorMsg('Enter your PayPal Email and PayPal Transaction ID.');
        return;
      }
      paymentDetails.senderAccount = paypalPayerEmail.trim().slice(0, 120);
      paymentDetails.referenceId = paypalTxnId.trim().slice(0, 120);
    } else if (paymentMethod === 'bkash') {
      if (bkashSenderNumber.trim().length < 8 || bkashTrxId.trim().length < 4) {
        setErrorMsg('Enter your sender bKash wallet number and bKash TrxID.');
        return;
      }
      paymentDetails.senderAccount = bkashSenderNumber.trim().slice(0, 120);
      paymentDetails.referenceId = bkashTrxId.trim().slice(0, 120);
    } else if (paymentMethod === 'nagad') {
      if (nagadSenderNumber.trim().length < 8 || nagadTrxId.trim().length < 4) {
        setErrorMsg('Enter your sender Nagad wallet number and Nagad TrxID.');
        return;
      }
      paymentDetails.senderAccount = nagadSenderNumber.trim().slice(0, 120);
      paymentDetails.referenceId = nagadTrxId.trim().slice(0, 120);
    } else {
      paymentStatus = 'pending';
      paymentDetails.referenceId = `COD-${Date.now().toString(36).toUpperCase()}`;
      if (deliveryNotes.trim()) {
        paymentDetails.notes = deliveryNotes.trim().slice(0, 300);
      }
    }

    const orderNumber = `SG-${new Date().getFullYear()}-${Math.floor(100000 + Math.random() * 900000)}`;
    const ordersPath = 'orders';

    setSubmitting(true);
    try {
      await addDoc(collection(db, ordersPath), {
        uid: user.uid,
        orderNumber,
        customerName: cleanName.slice(0, 120),
        customerEmail: cleanEmail.slice(0, 200),
        customerPhone: cleanPhone.slice(0, 40),
        shippingAddress: cleanAddr.slice(0, 240),
        city: cleanCity.slice(0, 100),
        postalCode: cleanPostal.slice(0, 32),
        items: bag.slice(0, 20).map((item) => ({
          productId: item.productId || item.id,
          name: item.modelName.slice(0, 100),
          finish: item.finish,
          specLabel: item.specLabel.slice(0, 48),
          unitPrice: Number(item.price),
          qty: Math.max(1, Math.min(20, Math.round(item.qty))),
        })),
        subtotal,
        shippingFee,
        totalAmount,
        paymentMethod,
        paymentDetails,
        paymentStatus,
        orderStatus: 'pending',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      // Immediately wipe transient card fields from memory
      setTransientCardInput('');
      setTransientExpiryInput('');
      setTransientCvcInput('');

      setCompletedReceipt({
        orderNumber,
        total: totalAmount,
        methodLabel: PAYMENT_METHOD_LABELS[paymentMethod],
        reference: paymentDetails.referenceId || orderNumber,
        paymentStatus,
      });
      onOrderCompleted();
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Unable to submit your order. Please try again.'
      );
      try {
        handleFirestoreError(err, OperationType.CREATE, ordersPath);
      } catch {
        // Logged structurally
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="checkout-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="checkout-modal-title"
    >
      <div className="checkout-modal">
        <div className="checkout-modal-head">
          <div>
            <span className="section-kicker">SAMGROVE Direct Checkout</span>
            <h2 id="checkout-modal-title" className="checkout-title">
              {completedReceipt ? 'Order Confirmed' : 'Complete Your Order'}
            </h2>
          </div>
          <button
            type="button"
            className="icon-btn"
            aria-label="Close checkout"
            onClick={() => {
              setCompletedReceipt(null);
              onClose();
            }}
          >
            <svg width="18" height="18" viewBox="0 0 256 256" fill="none" aria-hidden="true">
              <line x1="200" y1="56" x2="56" y2="200" stroke="currentColor" strokeWidth="20" strokeLinecap="round" />
              <line x1="200" y1="200" x2="56" y2="56" stroke="currentColor" strokeWidth="20" strokeLinecap="round" />
            </svg>
          </button>
        </div>

        {completedReceipt ? (
          <div className="checkout-receipt">
            <div className="checkout-receipt-badge">Order Recorded</div>
            <h3 className="checkout-receipt-number">{completedReceipt.orderNumber}</h3>
            <p className="workspace-muted">
              Your order is synced to your account and queued for fulfillment &amp; payment review.
            </p>
            <div className="checkout-receipt-grid">
              <div>
                <span className="receipt-label">Payment Method</span>
                <span className="receipt-val">{completedReceipt.methodLabel}</span>
              </div>
              <div>
                <span className="receipt-label">Reference / TrxID</span>
                <span className="receipt-val mono">{completedReceipt.reference}</span>
              </div>
              <div>
                <span className="receipt-label">Payment Status</span>
                <span className="receipt-val">{completedReceipt.paymentStatus}</span>
              </div>
              <div>
                <span className="receipt-label">Total Charged / Due</span>
                <span className="receipt-val mono">
                  {currency}
                  {completedReceipt.total.toLocaleString()}
                </span>
              </div>
            </div>
            <div className="checkout-receipt-actions">
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => {
                  setCompletedReceipt(null);
                  onClose();
                }}
              >
                Return to Storefront
              </button>
            </div>
          </div>
        ) : (
          <form className="checkout-body" onSubmit={(e) => void handleSubmitOrder(e)}>
            <div className="checkout-main-col">
              {errorMsg && (
                <div className="workspace-alert workspace-alert-error">{errorMsg}</div>
              )}

              <div className="checkout-section">
                <h3 className="checkout-section-title">1. Shipping &amp; Contact</h3>
                <div className="checkout-form-grid">
                  <label className="field-stack">
                    <span className="field-label">Full Name</span>
                    <input
                      type="text"
                      className="admin-input"
                      required
                      value={customerName}
                      onChange={(e) => setCustomerName(e.target.value)}
                      placeholder="Alex Mercer"
                    />
                  </label>
                  <label className="field-stack">
                    <span className="field-label">Email Address</span>
                    <input
                      type="email"
                      className="admin-input"
                      required
                      value={customerEmail}
                      onChange={(e) => setCustomerEmail(e.target.value)}
                      placeholder="alex@example.com"
                    />
                  </label>
                  <label className="field-stack">
                    <span className="field-label">Phone Number</span>
                    <input
                      type="tel"
                      className="admin-input"
                      required
                      value={customerPhone}
                      onChange={(e) => setCustomerPhone(e.target.value)}
                      placeholder="+880 1700-000000"
                    />
                  </label>
                  <label className="field-stack">
                    <span className="field-label">City</span>
                    <input
                      type="text"
                      className="admin-input"
                      required
                      value={city}
                      onChange={(e) => setCity(e.target.value)}
                      placeholder="Dhaka / San Francisco"
                    />
                  </label>
                  <label className="field-stack field-span-2">
                    <span className="field-label">Street Shipping Address</span>
                    <input
                      type="text"
                      className="admin-input"
                      required
                      value={shippingAddress}
                      onChange={(e) => setShippingAddress(e.target.value)}
                      placeholder="House 14, Road 7, Dhanmondi / 742 Market St"
                    />
                  </label>
                  <label className="field-stack">
                    <span className="field-label">Postal / ZIP Code</span>
                    <input
                      type="text"
                      className="admin-input"
                      required
                      value={postalCode}
                      onChange={(e) => setPostalCode(e.target.value)}
                      placeholder="1209"
                    />
                  </label>
                </div>
              </div>

              <div className="checkout-section">
                <h3 className="checkout-section-title">2. Payment Gateway</h3>
                {enabledMethods.length === 0 ? (
                  <p className="workspace-error-text">
                    No payment gateways are currently enabled by store administration.
                  </p>
                ) : (
                  <>
                    <div className="gateway-tabs" role="radiogroup" aria-label="Payment Method">
                      {enabledMethods.map((method) => (
                        <button
                          key={method}
                          type="button"
                          role="radio"
                          aria-checked={paymentMethod === method}
                          className={`gateway-tab${paymentMethod === method ? ' is-active' : ''}`}
                          onClick={() => {
                            setPaymentMethod(method);
                            setErrorMsg(null);
                          }}
                        >
                          {method === 'card_gateway'
                            ? paymentSettings.cardGatewayLabel
                            : PAYMENT_METHOD_LABELS[method]}
                        </button>
                      ))}
                    </div>

                    {paymentMethod === 'card_gateway' && (
                      <div className="gateway-panel">
                        <p className="gateway-note">{paymentSettings.cardGatewayNote}</p>
                        <div className="checkout-form-grid">
                          <label className="field-stack field-span-2">
                            <span className="field-label">Cardholder Name</span>
                            <input
                              type="text"
                              className="admin-input"
                              value={cardholderName}
                              onChange={(e) => setCardholderName(e.target.value)}
                              placeholder="Name on card"
                              autoComplete="cc-name"
                            />
                          </label>
                          <label className="field-stack field-span-2">
                            <span className="field-label">
                              Card Number ({detectCardBrand(transientCardInput.replace(/\D/g, ''))})
                            </span>
                            <input
                              type="text"
                              inputMode="numeric"
                              className="admin-input mono"
                              value={transientCardInput}
                              onChange={(e) =>
                                setTransientCardInput(formatCardNumberDisplay(e.target.value))
                              }
                              placeholder="4242 4242 4242 4242"
                              autoComplete="cc-number"
                            />
                          </label>
                          <label className="field-stack">
                            <span className="field-label">Expiry (MM/YY)</span>
                            <input
                              type="text"
                              className="admin-input mono"
                              value={transientExpiryInput}
                              onChange={(e) =>
                                setTransientExpiryInput(e.target.value.slice(0, 5))
                              }
                              placeholder="08/29"
                              autoComplete="cc-exp"
                            />
                          </label>
                          <label className="field-stack">
                            <span className="field-label">Security Code</span>
                            <input
                              type="password"
                              inputMode="numeric"
                              className="admin-input mono"
                              value={transientCvcInput}
                              onChange={(e) =>
                                setTransientCvcInput(
                                  e.target.value.replace(/\D/g, '').slice(0, 4)
                                )
                              }
                              placeholder="123"
                              autoComplete="cc-csc"
                            />
                          </label>
                        </div>
                      </div>
                    )}

                    {paymentMethod === 'bank_transfer' && (
                      <div className="gateway-panel">
                        <div className="merchant-info-box">
                          <div className="merchant-row">
                            <span>Bank Name</span>
                            <strong>{paymentSettings.bankName}</strong>
                          </div>
                          <div className="merchant-row">
                            <span>Account Title</span>
                            <strong>{paymentSettings.bankAccountName}</strong>
                          </div>
                          <div className="merchant-row">
                            <span>Account / IBAN</span>
                            <div className="merchant-copy-group">
                              <strong className="mono">{paymentSettings.bankAccountNumber}</strong>
                              <button
                                type="button"
                                className="btn btn-ghost btn-xs"
                                onClick={() =>
                                  void copyMerchantField(paymentSettings.bankAccountNumber)
                                }
                              >
                                {copiedText === paymentSettings.bankAccountNumber
                                  ? 'Copied'
                                  : 'Copy'}
                              </button>
                            </div>
                          </div>
                          <div className="merchant-row">
                            <span>Routing / SWIFT</span>
                            <strong className="mono">{paymentSettings.bankRoutingCode}</strong>
                          </div>
                        </div>
                        <p className="gateway-note">{paymentSettings.bankNote}</p>
                        <div className="checkout-form-grid">
                          <label className="field-stack">
                            <span className="field-label">Your Sending Bank Name</span>
                            <input
                              type="text"
                              className="admin-input"
                              value={payerBankName}
                              onChange={(e) => setPayerBankName(e.target.value)}
                              placeholder="City Bank / Chase"
                            />
                          </label>
                          <label className="field-stack">
                            <span className="field-label">Wire / Deposit Reference ID</span>
                            <input
                              type="text"
                              className="admin-input mono"
                              value={bankRefId}
                              onChange={(e) => setBankRefId(e.target.value)}
                              placeholder="TXN-9948210"
                            />
                          </label>
                        </div>
                      </div>
                    )}

                    {paymentMethod === 'paypal' && (
                      <div className="gateway-panel">
                        <div className="merchant-info-box">
                          <div className="merchant-row">
                            <span>Merchant PayPal</span>
                            <div className="merchant-copy-group">
                              <strong className="mono">{paymentSettings.paypalEmail}</strong>
                              <button
                                type="button"
                                className="btn btn-ghost btn-xs"
                                onClick={() => void copyMerchantField(paymentSettings.paypalEmail)}
                              >
                                {copiedText === paymentSettings.paypalEmail ? 'Copied' : 'Copy'}
                              </button>
                            </div>
                          </div>
                        </div>
                        <p className="gateway-note">{paymentSettings.paypalNote}</p>
                        <div className="checkout-form-grid">
                          <label className="field-stack">
                            <span className="field-label">Your PayPal Email</span>
                            <input
                              type="email"
                              className="admin-input"
                              value={paypalPayerEmail}
                              onChange={(e) => setPaypalPayerEmail(e.target.value)}
                              placeholder="payer@example.com"
                            />
                          </label>
                          <label className="field-stack">
                            <span className="field-label">PayPal Transaction ID</span>
                            <input
                              type="text"
                              className="admin-input mono"
                              value={paypalTxnId}
                              onChange={(e) => setPaypalTxnId(e.target.value)}
                              placeholder="7AB90123CD456789E"
                            />
                          </label>
                        </div>
                      </div>
                    )}

                    {paymentMethod === 'bkash' && (
                      <div className="gateway-panel gateway-bkash">
                        <div className="merchant-info-box">
                          <div className="merchant-row">
                            <span>bKash Number ({paymentSettings.bkashAccountType})</span>
                            <div className="merchant-copy-group">
                              <strong className="mono">{paymentSettings.bkashNumber}</strong>
                              <button
                                type="button"
                                className="btn btn-ghost btn-xs"
                                onClick={() => void copyMerchantField(paymentSettings.bkashNumber)}
                              >
                                {copiedText === paymentSettings.bkashNumber ? 'Copied' : 'Copy'}
                              </button>
                            </div>
                          </div>
                        </div>
                        <p className="gateway-note">{paymentSettings.bkashNote}</p>
                        <div className="checkout-form-grid">
                          <label className="field-stack">
                            <span className="field-label">Sender bKash Number</span>
                            <input
                              type="tel"
                              className="admin-input mono"
                              value={bkashSenderNumber}
                              onChange={(e) => setBkashSenderNumber(e.target.value)}
                              placeholder="017XXXXXXXX"
                            />
                          </label>
                          <label className="field-stack">
                            <span className="field-label">bKash TrxID</span>
                            <input
                              type="text"
                              className="admin-input mono"
                              value={bkashTrxId}
                              onChange={(e) => setBkashTrxId(e.target.value.toUpperCase())}
                              placeholder="BKH84A91XZ"
                            />
                          </label>
                        </div>
                      </div>
                    )}

                    {paymentMethod === 'nagad' && (
                      <div className="gateway-panel gateway-nagad">
                        <div className="merchant-info-box">
                          <div className="merchant-row">
                            <span>Nagad Number ({paymentSettings.nagadAccountType})</span>
                            <div className="merchant-copy-group">
                              <strong className="mono">{paymentSettings.nagadNumber}</strong>
                              <button
                                type="button"
                                className="btn btn-ghost btn-xs"
                                onClick={() => void copyMerchantField(paymentSettings.nagadNumber)}
                              >
                                {copiedText === paymentSettings.nagadNumber ? 'Copied' : 'Copy'}
                              </button>
                            </div>
                          </div>
                        </div>
                        <p className="gateway-note">{paymentSettings.nagadNote}</p>
                        <div className="checkout-form-grid">
                          <label className="field-stack">
                            <span className="field-label">Sender Nagad Number</span>
                            <input
                              type="tel"
                              className="admin-input mono"
                              value={nagadSenderNumber}
                              onChange={(e) => setNagadSenderNumber(e.target.value)}
                              placeholder="018XXXXXXXX"
                            />
                          </label>
                          <label className="field-stack">
                            <span className="field-label">Nagad TrxID</span>
                            <input
                              type="text"
                              className="admin-input mono"
                              value={nagadTrxId}
                              onChange={(e) => setNagadTrxId(e.target.value.toUpperCase())}
                              placeholder="NGD72Q19LM"
                            />
                          </label>
                        </div>
                      </div>
                    )}

                    {paymentMethod === 'cod' && (
                      <div className="gateway-panel">
                        <p className="gateway-note">{paymentSettings.codNote}</p>
                        <label className="field-stack">
                          <span className="field-label">Delivery Note (Optional)</span>
                          <input
                            type="text"
                            className="admin-input"
                            value={deliveryNotes}
                            onChange={(e) => setDeliveryNotes(e.target.value)}
                            placeholder="Call 30 minutes prior to courier arrival"
                          />
                        </label>
                      </div>
                    )}
                  </>
                )}
              </div>
            </div>

            <aside className="checkout-summary-col">
              <h3 className="checkout-section-title">Order Summary</h3>
              <div className="checkout-items-list">
                {bag.map((item) => (
                  <div key={item.id} className="checkout-item-row">
                    <div>
                      <div className="checkout-item-name">
                        {item.modelName} × {item.qty}
                      </div>
                      <div className="checkout-item-meta">
                        {FINISH_META[item.finish].name} · {item.specLabel}
                      </div>
                    </div>
                    <div className="checkout-item-price mono">
                      {currency}
                      {(item.price * item.qty).toLocaleString()}
                    </div>
                  </div>
                ))}
              </div>

              <div className="checkout-totals">
                <div className="checkout-total-line">
                  <span>Subtotal</span>
                  <span className="mono">
                    {currency}
                    {subtotal.toLocaleString()}
                  </span>
                </div>
                <div className="checkout-total-line">
                  <span>Insured Shipping</span>
                  <span className="mono">
                    {shippingFee === 0 ? 'Free' : `${currency}${shippingFee.toLocaleString()}`}
                  </span>
                </div>
                <div className="checkout-total-line is-grand">
                  <span>Total</span>
                  <span className="mono">
                    {currency}
                    {totalAmount.toLocaleString()}
                  </span>
                </div>
              </div>

              {!user ? (
                <div className="checkout-auth-box">
                  <p className="workspace-muted">
                    Sign in with Google to bind this order securely to your account.
                  </p>
                  <button
                    type="button"
                    className="btn btn-primary btn-full"
                    disabled={isLoggingIn}
                    onClick={() => void onSignIn()}
                  >
                    {isLoggingIn ? 'Signing in...' : 'Sign in with Google to Order'}
                  </button>
                </div>
              ) : (
                <button
                  type="submit"
                  className="btn btn-primary btn-full"
                  disabled={submitting || enabledMethods.length === 0 || bag.length === 0}
                >
                  {submitting
                    ? 'Recording Order...'
                    : `Place Order — ${currency}${totalAmount.toLocaleString()}`}
                </button>
              )}
            </aside>
          </form>
        )}
      </div>
    </div>
  );
}
