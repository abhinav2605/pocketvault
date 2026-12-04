import { useEffect, useId, useRef, useState } from "react";
import type { FormEvent, ReactNode } from "react";
import {
  ArrowDownToLine,
  ArrowRight,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  CreditCard,
  Ellipsis,
  Eye,
  EyeOff,
  Fingerprint,
  Grid2X2,
  LayoutList,
  LockKeyhole,
  LogOut,
  Menu,
  Plus,
  RefreshCw,
  Search,
  Settings2,
  ShieldCheck,
  Sparkles,
  Star,
  Trash2,
  Upload,
  Wallet,
  X,
} from "lucide-react";
import {
  decryptVault,
  deriveKey,
  encryptVault,
  isExpired,
  network,
  newSalt,
  parseEnvelope,
  STORAGE_KEY,
  validCardNumber,
} from "./vault";
import type { Card, Envelope } from "./vault";
import type { AccountProps } from "./Account";
import { CloudVaultError, readCloudVault, saveCloudVault } from "./cloud-vault";
import type { CloudVault } from "./cloud-vault";
import CardScanner from "./CardScanner";
import type { ScannedCard } from "./card-scan";
import { supabase, supabaseProjectUrl } from "./supabase";
import {
  biometricScope,
  biometricVault,
  noBiometrics,
} from "./biometric-vault";

const demoCards: Card[] = [
  {
    id: "demo-1",
    name: "Everyday essentials",
    bank: "Chase",
    holder: "ALEX MORGAN",
    number: "4111111111111111",
    expiry: "09/29",
    color: "forest",
    favorite: true,
  },
  {
    id: "demo-2",
    name: "A little more rewarding",
    bank: "American Express",
    holder: "ALEX MORGAN",
    number: "378282246310005",
    expiry: "06/30",
    color: "rose",
    favorite: true,
  },
  {
    id: "demo-3",
    name: "For the next adventure",
    bank: "Capital One",
    holder: "ALEX MORGAN",
    number: "5555555555554444",
    expiry: "12/28",
    color: "ink",
    favorite: false,
  },
];
type Auth = "create" | "unlock" | "restore" | null;

function Modal({
  title,
  children,
  onClose,
}: {
  title: string;
  children: ReactNode;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  const titleId = useId();
  useEffect(() => {
    closeRef.current = onClose;
  }, [onClose]);
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    const root = ref.current;
    root?.querySelector<HTMLElement>("input,button")?.focus();
    function keydown(event: KeyboardEvent) {
      if (event.key === "Escape") closeRef.current();
      if (event.key !== "Tab" || !root) return;
      const focusable = Array.from(
        root.querySelectorAll<HTMLElement>(
          "button:not(:disabled),input:not(:disabled),select,textarea,a[href]",
        ),
      );
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last?.focus();
      }
      if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first?.focus();
      }
    }
    document.addEventListener("keydown", keydown);
    return () => {
      document.removeEventListener("keydown", keydown);
      previous?.focus();
    };
  }, []);
  return (
    <div
      className="modal-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        ref={ref}
      >
        <div className="modal-heading">
          <h2 id={titleId}>{title}</h2>
          <button
            className="icon-button"
            onClick={onClose}
            aria-label="Close dialog"
          >
            <X size={20} />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

function Brand() {
  return (
    <div className="brand">
      <span className="brand-icon">
        <Wallet size={23} strokeWidth={1.7} />
      </span>
      <span>
        pocket<span className="brand-light">vault</span>
        <span className="brand-dot">.</span>
      </span>
    </div>
  );
}

function PlasticCard({ card }: { card: Card }) {
  return (
    <div className={`plastic-card ${card.color}`}>
      <div className="plastic-top">
        <span>{card.bank}</span>
        <span className="contactless">)))</span>
      </div>
      <div className="card-chip" aria-hidden="true">
        <span />
        <span />
        <span />
      </div>
      <div className="plastic-number">
        •••• &nbsp;•••• &nbsp;•••• &nbsp;{card.number.slice(-4)}
      </div>
      <div className="plastic-bottom">
        <div>
          <small>CARDHOLDER</small>
          <span>{card.holder}</span>
        </div>
        <div>
          <small>VALID THRU</small>
          <span>{card.expiry}</span>
        </div>
        <strong className={`network ${network(card.number).toLowerCase()}`}>
          {network(card.number) === "Mastercard" ? (
            <span className="mastercard-mark">
              <i />
              <i />
            </span>
          ) : network(card.number) === "Amex" ? (
            <>
              AMERICAN
              <br />
              EXPRESS
            </>
          ) : (
            network(card.number)
          )}
        </strong>
      </div>
    </div>
  );
}

function App({ account, onSignIn, onSignOut }: AccountProps) {
  const [mode, setMode] = useState<
    "demo" | "locked" | "open" | "loading" | "unavailable"
  >(account ? "loading" : "demo");
  const [cloudVault, setCloudVault] = useState<CloudVault | null>(null);
  const [cloudError, setCloudError] = useState("");
  const [cloudCheck, setCloudCheck] = useState(0);
  const [hasLegacyVault] = useState(() => {
    try {
      return !!localStorage.getItem(STORAGE_KEY);
    } catch {
      return false;
    }
  });
  const accountId = account?.id;
  const [cards, setCards] = useState<Card[]>([]);
  const [key, setKey] = useState<CryptoKey | null>(null);
  const [salt, setSalt] = useState("");
  const [section, setSection] = useState<"cards" | "favorites">("cards");
  const [search, setSearch] = useState("");
  const [brandFilter, setBrandFilter] = useState("all");
  const [layout, setLayout] = useState<"grid" | "list">("grid");
  const [selectedId, setSelectedId] = useState("demo-1");
  const [revealed, setRevealed] = useState(false);
  const [auth, setAuth] = useState<Auth>(null);
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [biometrics, setBiometrics] = useState(noBiometrics);
  const [biometricCheck, setBiometricCheck] = useState(0);
  const [biometricEnrollment, setBiometricEnrollment] = useState(false);
  const [biometricPassword, setBiometricPassword] = useState("");
  const [biometricError, setBiometricError] = useState("");
  const [editing, setEditing] = useState<Card | "new" | null>(null);
  const [scanning, setScanning] = useState(false);
  const cardForm = useRef<HTMLFormElement>(null);
  const [deleting, setDeleting] = useState<Card | null>(null);
  const [settings, setSettings] = useState(false);
  const [mobileNav, setMobileNav] = useState(false);
  const [toast, setToast] = useState("");
  const [copied, setCopied] = useState("");
  const [lockMinutes, setLockMinutes] = useState(5);
  const [pendingBackup, setPendingBackup] = useState<Envelope | null>(null);
  const [installPrompt, setInstallPrompt] = useState<
    (Event & { prompt: () => Promise<void> }) | null
  >(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const session = useRef(0);
  const biometricAccountScope =
    accountId && supabaseProjectUrl
      ? biometricScope(supabaseProjectUrl, accountId)
      : "";
  const biometricContext = cloudVault?.envelope.salt ?? "";
  const displayedCards = mode === "demo" ? demoCards : cards;
  const filtered = displayedCards.filter(
    (card) =>
      (section !== "favorites" || card.favorite) &&
      (brandFilter === "all" || network(card.number) === brandFilter) &&
      `${card.name} ${card.bank} ${card.holder} ${card.number.slice(-4)}`
        .toLowerCase()
        .includes(search.toLowerCase()),
  );
  const selected =
    displayedCards.find((card) => card.id === selectedId) ?? displayedCards[0];

  useEffect(() => {
    if (!accountId || !supabase) return;
    const sessionGuard = session;
    let active = true;
    readCloudVault(supabase, accountId)
      .then((vault) => {
        if (!active) return;
        setCloudVault(vault);
        setMode(vault ? "locked" : "demo");
        setCloudError("");
      })
      .catch((failure: unknown) => {
        if (!active) return;
        setCloudError(
          failure instanceof CloudVaultError
            ? failure.message
            : "Unable to load your cloud vault. Check your connection and retry.",
        );
        setMode("unavailable");
      });
    return () => {
      active = false;
      sessionGuard.current++;
      void biometricVault.cancel().catch(() => {});
    };
  }, [accountId, cloudCheck]);

  useEffect(() => {
    if (!biometricAccountScope || !biometricContext) return;
    let active = true;
    biometricVault
      .status(biometricAccountScope, biometricContext)
      .then((status) => {
        if (active) setBiometrics(status);
      })
      .catch(() => {
        if (active) setBiometrics(noBiometrics);
      });
    return () => {
      active = false;
    };
  }, [biometricAccountScope, biometricContext, biometricCheck]);

  function notify(message: string) {
    setToast(message);
  }
  function closeAuth() {
    if (busy) return;
    setAuth(null);
    setPassword("");
    setConfirmation("");
    setError("");
    setPendingBackup(null);
  }
  function openAuth(next: Auth) {
    setBiometricError("");
    if (!account) {
      onSignIn();
      return;
    }
    setPassword("");
    setConfirmation("");
    setError("");
    setAuth(next);
  }
  function lock() {
    session.current++;
    void biometricVault.cancel().catch(() => {});
    setBiometricEnrollment(false);
    setBiometricPassword("");
    setBiometricError("");
    setBusy(false);
    setCards([]);
    setKey(null);
    setSalt("");
    setMode("locked");
    setRevealed(false);
    setEditing(null);
    setSettings(false);
    setDeleting(null);
    setAuth(null);
    setPassword("");
    setConfirmation("");
    setSearch("");
    setToast("");
    setCopied("");
    setPendingBackup(null);
  }

  function refreshCloud() {
    lock();
    setCloudError("");
    setMode("loading");
    setCloudCheck((value) => value + 1);
  }

  useEffect(() => {
    if (!toast) return;
    const timeout = setTimeout(() => {
      setToast("");
      setCopied("");
    }, 3500);
    return () => clearTimeout(timeout);
  }, [toast]);

  useEffect(() => {
    const listener = (event: Event) => {
      event.preventDefault();
      setInstallPrompt(event as Event & { prompt: () => Promise<void> });
    };
    window.addEventListener("beforeinstallprompt", listener);
    return () => window.removeEventListener("beforeinstallprompt", listener);
  }, []);

  useEffect(() => {
    if (mode !== "open") return;
    let timer: ReturnType<typeof setTimeout>;
    let hiddenAt = 0;
    function reset() {
      clearTimeout(timer);
      timer = setTimeout(lock, lockMinutes * 60_000);
    }
    function visibility() {
      if (document.hidden) {
        hiddenAt = Date.now();
        clearTimeout(timer);
        timer = setTimeout(lock, 60_000);
      } else if (hiddenAt && Date.now() - hiddenAt >= 60_000) lock();
      else {
        hiddenAt = 0;
        reset();
      }
    }
    reset();
    window.addEventListener("pointerdown", reset);
    window.addEventListener("keydown", reset);
    document.addEventListener("visibilitychange", visibility);
    function storage(event: StorageEvent) {
      if (event.key === STORAGE_KEY || event.key === null) lock();
    }
    window.addEventListener("storage", storage);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("pointerdown", reset);
      window.removeEventListener("keydown", reset);
      document.removeEventListener("visibilitychange", visibility);
      window.removeEventListener("storage", storage);
    };
  }, [mode, lockMinutes]);

  useEffect(() => {
    if (!revealed) return;
    const timer = setTimeout(() => setRevealed(false), 20_000);
    return () => clearTimeout(timer);
  }, [revealed]);

  async function authenticate(event: FormEvent) {
    event.preventDefault();
    if (!account || !supabase) {
      onSignIn();
      return;
    }
    setError("");
    if (auth === "create" && password !== confirmation) {
      setError("The passwords do not match.");
      return;
    }
    const currentSession = session.current;
    setBusy(true);
    try {
      let nextCloud = cloudVault;
      if (auth === "unlock")
        nextCloud = await readCloudVault(supabase, account.id);
      const envelope =
        auth === "create" ? null : (pendingBackup ?? nextCloud?.envelope);
      if (auth !== "create" && !envelope)
        throw new CloudVaultError(
          "No cloud vault was found. Refresh to check your account before continuing.",
          "invalid",
        );
      const nextSalt = envelope?.salt ?? newSalt();
      const nextKey = await deriveKey(password, nextSalt);
      const nextCards = envelope ? await decryptVault(envelope, nextKey) : [];
      if (session.current !== currentSession) return;
      if (auth === "create" || auth === "restore") {
        const encrypted =
          envelope ?? (await encryptVault(nextCards, nextKey, nextSalt));
        if (session.current !== currentSession) return;
        nextCloud = await saveCloudVault(
          supabase,
          account.id,
          encrypted,
          auth === "create" ? 0 : (cloudVault?.revision ?? 0),
        );
      }
      if (session.current !== currentSession) return;
      session.current++;
      setCloudVault(nextCloud);
      setCloudError("");
      setKey(nextKey);
      setSalt(nextSalt);
      setCards(nextCards);
      setSelectedId(nextCards[0]?.id ?? "");
      setMode("open");
      setAuth(null);
      setPassword("");
      setConfirmation("");
      setError("");
      setPendingBackup(null);
      setSettings(false);
      setBiometricCheck((value) => value + 1);
      notify(
        auth === "create"
          ? "Your encrypted cloud vault is ready."
          : auth === "restore"
            ? "Encrypted backup saved to your cloud vault."
            : "Latest cloud vault unlocked.",
      );
    } catch (failure) {
      setError(
        failure instanceof CloudVaultError
          ? failure.message
          : auth === "create"
            ? "Could not create your encrypted cloud vault. Check your connection and retry."
            : "Unable to unlock. Check your password and vault file.",
      );
    } finally {
      setBusy(false);
    }
  }

  async function enrollBiometrics(event: FormEvent) {
    event.preventDefault();
    if (!account || !supabase || !cloudVault || busy || mode !== "open") return;
    const currentSession = session.current;
    setBusy(true);
    setBiometricError("");
    try {
      const latest = await readCloudVault(supabase, account.id);
      if (!latest || latest.envelope.salt !== cloudVault.envelope.salt)
        throw new Error(
          "The cloud vault changed. Refresh and unlock with your master password before enabling biometrics.",
        );
      if (session.current !== currentSession) return;
      await biometricVault.enroll(
        biometricAccountScope,
        latest.envelope,
        biometricPassword,
      );
      if (session.current !== currentSession) {
        await biometricVault.disable(biometricAccountScope);
        return;
      }
      setBiometricEnrollment(false);
      setBiometricPassword("");
      setBiometricCheck((value) => value + 1);
      notify("Biometric vault unlocking enabled on this device.");
    } catch (failure) {
      if (session.current === currentSession)
        setBiometricError(
          failure instanceof Error
            ? failure.message
            : "Unable to enable biometrics. Use your master password.",
        );
    } finally {
      if (session.current === currentSession) setBusy(false);
    }
  }

  async function disableBiometrics() {
    if (!biometricAccountScope || busy) return;
    const currentSession = session.current;
    setBusy(true);
    try {
      await biometricVault.disable(biometricAccountScope);
      if (session.current !== currentSession) return;
      setBiometrics({ ...biometrics, enrolled: false });
      setBiometricCheck((value) => value + 1);
      notify("This account's biometric keys were removed from this device.");
    } catch {
      if (session.current === currentSession)
        notify(
          "Unable to remove biometric enrollment. Retry before signing out.",
        );
    } finally {
      if (session.current === currentSession) setBusy(false);
    }
  }

  async function unlockWithBiometrics() {
    if (
      !account ||
      !supabase ||
      !biometricAccountScope ||
      busy ||
      mode !== "locked"
    )
      return;
    const currentSession = session.current;
    setBusy(true);
    setBiometricError("");
    try {
      const latest = await readCloudVault(supabase, account.id);
      if (!latest)
        throw new Error(
          "No cloud vault was found. Use your master password or refresh your account.",
        );
      if (session.current !== currentSession) return;
      const status = await biometricVault.status(
        biometricAccountScope,
        latest.envelope.salt,
      );
      if (session.current !== currentSession) return;
      setBiometrics(status);
      if (!status.available || !status.enrolled)
        throw new Error(
          "Biometrics are unavailable for the latest vault. Use your master password, then enroll again in settings.",
        );
      const unlocked = await biometricVault.unlock(
        biometricAccountScope,
        latest.envelope,
      );
      if (session.current !== currentSession) return;
      session.current++;
      setCloudVault(latest);
      setCloudError("");
      setKey(unlocked.key);
      setSalt(latest.envelope.salt);
      setCards(unlocked.cards);
      setSelectedId(unlocked.cards[0]?.id ?? "");
      setRevealed(false);
      setMode("open");
      setBusy(false);
      notify("Vault unlocked with device biometrics.");
    } catch (failure) {
      if (session.current === currentSession) {
        setBiometricError(
          failure instanceof Error
            ? failure.message
            : "Biometric unlock failed. Use your master password.",
        );
        setBiometricCheck((value) => value + 1);
      }
    } finally {
      if (session.current === currentSession) setBusy(false);
    }
  }

  async function persist(next: Card[]): Promise<boolean> {
    if (!key || busy || !account || !supabase || !cloudVault) return false;
    const currentSession = session.current;
    setBusy(true);
    try {
      const encrypted = await encryptVault(next, key, salt);
      if (session.current !== currentSession) return false;
      const saved = await saveCloudVault(
        supabase,
        account.id,
        encrypted,
        cloudVault.revision,
      );
      if (session.current !== currentSession) return false;
      setCloudVault(saved);
      setCloudError("");
      setCards(next);
      return true;
    } catch (failure) {
      const message =
        failure instanceof CloudVaultError
          ? failure.message
          : "Cloud save was not confirmed. Reconnect and reload before retrying.";
      setCloudError(message);
      setError(message);
      notify(message);
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function copy(value: string, label: string) {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(label);
      notify(`${label} copied. Clear your clipboard after use.`);
    } catch {
      notify(
        "Clipboard unavailable. Use HTTPS or localhost and allow clipboard access.",
      );
    }
  }
  function addCard() {
    if (mode === "demo") openAuth("create");
    else {
      setError("");
      setEditing("new");
    }
  }
  async function toggleFavorite(card: Card) {
    if (mode === "demo") {
      openAuth("create");
      return;
    }
    await persist(
      cards.map((item) =>
        item.id === card.id ? { ...item, favorite: !item.favorite } : item,
      ),
    );
  }
  async function saveCard(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (scanning) return;
    setError("");
    const form = new FormData(event.currentTarget);
    const number = String(form.get("number")).replace(/[ -]/g, "");
    if (!validCardNumber(number)) {
      setError("Enter a valid credit card number.");
      return;
    }
    const expiry = String(form.get("expiry"));
    if (!/^(0[1-9]|1[0-2])\/\d{2}$/.test(expiry)) {
      setError("Use MM/YY for the expiry date.");
      return;
    }
    const card: Card = {
      id: editing && editing !== "new" ? editing.id : crypto.randomUUID(),
      name: String(form.get("name")).trim(),
      bank: String(form.get("bank")).trim(),
      holder: String(form.get("holder")).trim().toUpperCase(),
      number,
      expiry,
      billingAddress: String(form.get("billingAddress")).trim(),
      color: form.get("color") as Card["color"],
      favorite: editing && editing !== "new" ? editing.favorite : false,
    };
    if (!card.name || !card.bank || !card.holder) {
      setError("Card name, bank, and cardholder are required.");
      return;
    }
    const next =
      editing === "new"
        ? [...cards, card]
        : cards.map((item) => (item.id === card.id ? card : item));
    if (await persist(next)) {
      setSelectedId(card.id);
      setEditing(null);
      notify("Encrypted card saved to the cloud.");
    }
  }
  function applyScannedCard(card: ScannedCard) {
    const form = cardForm.current;
    if (!form) return;
    for (const name of ["number", "expiry", "holder"] as const) {
      const input = form.elements.namedItem(name);
      if (
        input instanceof HTMLInputElement &&
        !input.value.trim() &&
        card[name]
      )
        input.value = card[name];
    }
    setError("");
    notify(
      "Detected details added to empty fields. Review the card and choose Save card.",
    );
  }

  function exportBackup() {
    try {
      if (!cloudVault) throw new Error();
      const stored = JSON.stringify(cloudVault.envelope);
      const url = URL.createObjectURL(
        new Blob([stored], { type: "application/json" }),
      );
      const link = document.createElement("a");
      link.href = url;
      link.download = `pocket-vault-${new Date().toISOString().slice(0, 10)}.json`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      notify("Encrypted backup downloaded.");
    } catch {
      notify("No saved vault is available to export.");
    }
  }
  async function importBackup(file?: File) {
    if (!file) return;
    if (!account) {
      onSignIn();
      return;
    }
    try {
      if (file.size > 1_000_000) throw new Error("Backup is too large.");
      const envelope = parseEnvelope(await file.text());
      setSettings(false);
      openAuth("restore");
      setPendingBackup(envelope);
    } catch {
      notify("This backup is invalid or too large.");
    }
    if (fileInput.current) fileInput.current.value = "";
  }

  function migrateLegacyVault() {
    if (!account) {
      onSignIn();
      return;
    }
    try {
      const envelope = parseEnvelope(localStorage.getItem(STORAGE_KEY) ?? "");
      setSettings(false);
      openAuth("restore");
      setPendingBackup(envelope);
    } catch {
      notify(
        "This browser has no valid legacy vault. Import an encrypted backup instead.",
      );
    }
  }

  if (mode === "loading" || mode === "unavailable")
    return (
      <main className="lock-screen">
        <Brand />
        <div className="lock-content">
          <div className="lock-illustration">
            <ShieldCheck size={55} strokeWidth={1} />
          </div>
          <h1>
            {mode === "loading" ? "Loading your vault..." : "Cloud unavailable"}
          </h1>
          {mode === "loading" ? (
            <p role="status">Checking the latest encrypted copy.</p>
          ) : (
            <>
              <p className="form-error" role="alert">
                {cloudError}
              </p>
              <button className="button primary" onClick={refreshCloud}>
                <RefreshCw size={16} />
                Retry cloud connection
              </button>
              <button className="text-button account-link" onClick={onSignOut}>
                <LogOut size={15} />
                Sign out
              </button>
            </>
          )}
        </div>
      </main>
    );

  return (
    <>
      <input
        className="visually-hidden"
        type="file"
        accept=".json,application/json"
        ref={fileInput}
        onChange={(event) => void importBackup(event.target.files?.[0])}
        aria-label="Import encrypted vault backup"
        tabIndex={-1}
      />
      {mode === "locked" ? (
        <main className="lock-screen">
          <Brand />
          <div className="lock-content">
            <div className="lock-illustration">
              <ShieldCheck size={64} strokeWidth={1} />
            </div>
            <span className="eyebrow">YOURS. AND ONLY YOURS.</span>
            <h1>
              Your cards.
              <br />
              Under lock & key.
            </h1>
            <p>
              Your vault is locked. Your encrypted cards are right where you
              left them.
            </p>
            <button
              className="button primary"
              onClick={() => openAuth("unlock")}
              disabled={busy}
            >
              <LockKeyhole size={17} />
              Unlock vault
            </button>
            {biometrics.supported && biometrics.enrolled && (
              <button
                className="button biometric-unlock"
                disabled={busy || !biometrics.available}
                onClick={() => void unlockWithBiometrics()}
              >
                <Fingerprint size={18} />
                {busy ? "Authenticating..." : "Unlock with biometrics"}
              </button>
            )}
            {biometricError && (
              <p className="form-error biometric-message" role="alert">
                {biometricError}
              </p>
            )}
            <button
              className="text-button"
              onClick={() => fileInput.current?.click()}
            >
              <Upload size={15} />
              Restore an encrypted backup
            </button>
            <div className="cloud-actions account-link">
              <button
                className="text-button"
                onClick={refreshCloud}
                disabled={busy}
              >
                <RefreshCw size={15} />
                Refresh cloud vault
              </button>
              <button
                className="text-button"
                onClick={onSignOut}
                disabled={busy}
              >
                <LogOut size={15} />
                Sign out
              </button>
            </div>
          </div>
          <p className="lock-foot">
            <ShieldCheck size={15} />
            Encrypted on your device. Stored in your account.
          </p>
        </main>
      ) : (
        <div className="app-shell">
          <aside className={`sidebar ${mobileNav ? "mobile-open" : ""}`}>
            <Brand />
            <button
              className="mobile-close icon-button"
              aria-label="Close navigation"
              onClick={() => setMobileNav(false)}
            >
              <X size={20} />
            </button>
            <span className="nav-caption">YOUR SPACE</span>
            <nav aria-label="Main navigation">
              <button
                className={`nav-item ${section === "cards" ? "active" : ""}`}
                onClick={() => {
                  setSection("cards");
                  setMobileNav(false);
                }}
              >
                <Wallet size={19} />
                <span>All cards</span>
                <span className="nav-count">{displayedCards.length}</span>
              </button>
              <button
                className={`nav-item ${section === "favorites" ? "active" : ""}`}
                onClick={() => {
                  setSection("favorites");
                  setMobileNav(false);
                }}
              >
                <Star size={19} />
                <span>Favourites</span>
                <span className="nav-count">
                  {displayedCards.filter((card) => card.favorite).length}
                </span>
              </button>
              <button
                className="nav-item"
                onClick={() => {
                  setSettings(true);
                  setMobileNav(false);
                }}
              >
                <Settings2 size={19} />
                <span>Vault settings</span>
              </button>
            </nav>
            <div className="sidebar-bottom">
              <div className="privacy-seal">
                <div className="seal-icon">
                  <Fingerprint size={29} strokeWidth={1.3} />
                </div>
                <strong>Private by design.</strong>
                <p>
                  Your cards belong to you.
                  <br />
                  Encrypted before they leave.
                </p>
                <span>
                  <span className="status-dot" />
                  {mode === "demo" ? "Demo preview" : "AES-256 encrypted"}
                </span>
              </div>
              <button
                className="sidebar-user"
                onClick={() => (mode === "demo" ? openAuth("create") : lock())}
              >
                <span className="avatar">
                  <LockKeyhole size={18} />
                </span>
                <span>
                  <strong>Personal vault</strong>
                  <small>
                    {mode === "demo" ? "Set up your space" : "Lock your vault"}
                  </small>
                </span>
                <ChevronRight size={17} />
              </button>
            </div>
          </aside>
          {mobileNav && (
            <button
              className="nav-scrim"
              aria-label="Close navigation"
              onClick={() => setMobileNav(false)}
            />
          )}
          <div className="workspace">
            <header className="topbar">
              <div className="breadcrumb">
                <button
                  className="icon-button mobile-menu"
                  onClick={() => setMobileNav(true)}
                  aria-label="Open navigation"
                >
                  <Menu size={21} />
                </button>
                <ShieldCheck size={17} />
                <span>Personal vault</span>
                <ChevronRight size={13} />
                <strong>
                  {section === "cards" ? "All cards" : "Favourites"}
                </strong>
              </div>
              <div className="topbar-actions">
                <span className="local-indicator">
                  <span className="status-dot" />
                  {mode === "demo"
                    ? account
                      ? "Account connected"
                      : "Preview only"
                    : busy
                      ? "Saving to cloud..."
                      : cloudError
                        ? "Save not confirmed"
                        : `Cloud confirmed · revision ${cloudVault?.revision}`}
                </span>
                <button
                  className="button lock-button"
                  onClick={() =>
                    mode === "demo" ? openAuth("create") : lock()
                  }
                >
                  <LockKeyhole size={15} />
                  {mode === "demo"
                    ? account
                      ? "Set up vault"
                      : "Sign in"
                    : "Lock vault"}
                </button>
                {account && (
                  <button
                    className="icon-button"
                    aria-label="Refresh cloud vault"
                    title="Refresh cloud vault"
                    disabled={busy}
                    onClick={refreshCloud}
                  >
                    <RefreshCw size={16} />
                  </button>
                )}
              </div>
            </header>
            <main className="main-content">
              <div className="page-heading">
                <div>
                  <span className="eyebrow">LESS SEARCHING. MORE LIVING.</span>
                  <h1>
                    {section === "cards"
                      ? "Your cards, together."
                      : "Your go-to cards."}
                  </h1>
                  <p>A little order for the cards you carry.</p>
                </div>
                <button className="button primary" onClick={addCard}>
                  <Plus size={18} />
                  Add a card
                </button>
              </div>
              {mode === "demo" && (
                <div className="demo-banner">
                  <span className="demo-badge">
                    <Sparkles size={15} />
                    TAKE A LOOK AROUND
                  </span>
                  <p>
                    You’re viewing sample cards. Your own vault starts fresh.
                  </p>
                  <button onClick={() => openAuth("create")}>
                    Make it yours
                    <ArrowRight size={15} />
                  </button>
                </div>
              )}
              {cloudError && (
                <p className="cloud-warning" role="alert">
                  {cloudError}
                </p>
              )}
              {account && hasLegacyVault && mode === "demo" && (
                <div className="cloud-warning">
                  A browser-only vault was found. It has not been uploaded.
                  <button className="text-button" onClick={migrateLegacyVault}>
                    <Upload size={15} />
                    Migrate browser vault to this account
                  </button>
                </div>
              )}
              <div className="vault-layout">
                <section className="card-collection" aria-label="Your cards">
                  <div className="collection-heading">
                    <div>
                      <h2>
                        {section === "cards" ? "All cards" : "Favourites"}
                        <span className="count-pill">{filtered.length}</span>
                      </h2>
                      <p>
                        {section === "cards"
                          ? "A place for every possibility."
                          : "The ones you reach for most."}
                      </p>
                    </div>
                    <div className="layout-switch" aria-label="Card layout">
                      <button
                        aria-label="Grid view"
                        aria-pressed={layout === "grid"}
                        onClick={() => setLayout("grid")}
                      >
                        <Grid2X2 size={16} />
                      </button>
                      <button
                        aria-label="List view"
                        aria-pressed={layout === "list"}
                        onClick={() => setLayout("list")}
                      >
                        <LayoutList size={17} />
                      </button>
                    </div>
                  </div>
                  <div className="collection-tools">
                    <div className="search-box">
                      <Search size={17} />
                      <input
                        placeholder="Find a card..."
                        aria-label="Search cards"
                        value={search}
                        onChange={(event) => setSearch(event.target.value)}
                      />
                      {search && (
                        <button
                          aria-label="Clear search"
                          onClick={() => setSearch("")}
                        >
                          <X size={15} />
                        </button>
                      )}
                      <span className="search-hint">Search</span>
                    </div>
                    <div className="filter-select">
                      <select
                        aria-label="Filter by card network"
                        value={brandFilter}
                        onChange={(event) => setBrandFilter(event.target.value)}
                      >
                        <option value="all">All networks</option>
                        {["Visa", "Mastercard", "Amex", "Discover", "Card"].map(
                          (item) => (
                            <option key={item}>{item}</option>
                          ),
                        )}
                      </select>
                      <ChevronDown size={14} />
                    </div>
                  </div>
                  <div
                    className={`cards-grid ${layout === "list" ? "list-view" : ""}`}
                  >
                    {filtered.map((card) => (
                      <article
                        key={card.id}
                        className={`card-item ${selected?.id === card.id ? "selected" : ""}`}
                      >
                        <button
                          className="card-select"
                          onClick={() => {
                            setSelectedId(card.id);
                            setRevealed(false);
                          }}
                          aria-label={`View ${card.name}`}
                          aria-pressed={selected?.id === card.id}
                        >
                          <PlasticCard card={card} />
                        </button>
                        <div className="card-caption">
                          <button
                            className="card-name"
                            onClick={() => {
                              setSelectedId(card.id);
                              setRevealed(false);
                            }}
                          >
                            <strong>{card.name}</strong>
                            <span>
                              {network(card.number)}
                              <i />
                              {isExpired(card.expiry)
                                ? "Expired"
                                : "Credit card"}
                              <span className="ending">
                                ending {card.number.slice(-4)}
                              </span>
                            </span>
                          </button>
                          <button
                            className={`icon-button favorite-button ${card.favorite ? "is-favorite" : ""}`}
                            onClick={() => void toggleFavorite(card)}
                            disabled={busy}
                            title={
                              card.favorite
                                ? "Remove favourite"
                                : "Add favourite"
                            }
                            aria-label={`${card.favorite ? "Unfavourite" : "Favourite"} ${card.name}`}
                            aria-pressed={card.favorite}
                          >
                            <Star
                              size={17}
                              fill={card.favorite ? "currentColor" : "none"}
                            />
                          </button>
                        </div>
                      </article>
                    ))}
                    {!search &&
                      brandFilter === "all" &&
                      section === "cards" && (
                        <button className="add-card-tile" onClick={addCard}>
                          <span>
                            <Plus size={24} strokeWidth={1.4} />
                          </span>
                          <strong>A little room for more.</strong>
                          <p>Add another card to your vault</p>
                          <span className="add-card-link">
                            Add a card
                            <ArrowRight size={14} />
                          </span>
                        </button>
                      )}
                  </div>
                  {filtered.length === 0 &&
                    (search ||
                      brandFilter !== "all" ||
                      section === "favorites") && (
                      <div className="empty-state">
                        <Search size={27} />
                        <h3>No cards here yet.</h3>
                        <p>
                          {section === "favorites"
                            ? "Your starred cards will appear here."
                            : "No cards match these filters."}
                        </p>
                        <button
                          className="text-button"
                          onClick={() => {
                            setSearch("");
                            setBrandFilter("all");
                            setSection("cards");
                          }}
                        >
                          View all cards
                          <ArrowRight size={15} />
                        </button>
                      </div>
                    )}
                  <div className="collection-footnote">
                    <ShieldCheck size={16} />
                    <span>
                      {mode === "demo"
                        ? "Sample data only. No real payment details."
                        : "Encrypted on your device. Saved only after cloud confirmation."}
                    </span>
                  </div>
                </section>
                <aside
                  className="details-panel"
                  aria-label="Selected card details"
                >
                  {selected ? (
                    <>
                      <div className="details-title">
                        <h2>Card details</h2>
                        <button
                          className="icon-button"
                          title="Edit card"
                          aria-label="Edit selected card"
                          onClick={() => {
                            if (mode === "demo") openAuth("create");
                            else {
                              setError("");
                              setEditing(selected);
                            }
                          }}
                        >
                          <Ellipsis size={21} />
                        </button>
                      </div>
                      <div className="selected-card-summary">
                        <span className={`mini-card ${selected.color}`}>
                          <CreditCard size={22} />
                        </span>
                        <div>
                          <h3>{selected.name}</h3>
                          <p>
                            {selected.bank}{" "}
                            <span>•• {selected.number.slice(-4)}</span>
                          </p>
                        </div>
                      </div>
                      <div className="detail-divider" />
                      <div className="details-section-heading">
                        <span>PAYMENT DETAILS</span>
                        <button
                          className="icon-button"
                          title={
                            revealed
                              ? "Hide card number"
                              : "Reveal for 20 seconds"
                          }
                          aria-label={
                            revealed ? "Hide card number" : "Reveal card number"
                          }
                          aria-pressed={revealed}
                          onClick={() => setRevealed(!revealed)}
                        >
                          {revealed ? <EyeOff size={17} /> : <Eye size={17} />}
                        </button>
                      </div>
                      {[
                        {
                          label: "Cardholder name",
                          value: selected.holder,
                          display: selected.holder,
                        },
                        {
                          label: "Card number",
                          value: selected.number,
                          display: revealed
                            ? selected.number.replace(/(.{4})/g, "$1 ").trim()
                            : `••••  ••••  ••••  ${selected.number.slice(-4)}`,
                        },
                        {
                          label: "Expiry date",
                          value: selected.expiry,
                          display: selected.expiry,
                        },
                        ...(selected.billingAddress
                          ? [
                              {
                                label: "Billing address",
                                value: selected.billingAddress,
                                display: selected.billingAddress,
                              },
                            ]
                          : []),
                      ].map((field) => (
                        <div className="detail-field" key={field.label}>
                          <div>
                            <span>{field.label}</span>
                            <strong
                              className={
                                field.label === "Card number"
                                  ? "number-text"
                                  : ""
                              }
                            >
                              {field.display}
                            </strong>
                          </div>
                          <button
                            className="icon-button copy-button"
                            aria-label={`Copy ${field.label.toLowerCase()}`}
                            title={`Copy ${field.label.toLowerCase()}`}
                            onClick={() => void copy(field.value, field.label)}
                          >
                            {copied === field.label ? (
                              <Check size={16} />
                            ) : (
                              <Copy size={16} />
                            )}
                          </button>
                        </div>
                      ))}
                      <div className="cvv-note">
                        <LockKeyhole size={15} />
                        <div>
                          <strong>CVV stays with your card.</strong>
                          <p>We never store security codes.</p>
                        </div>
                      </div>
                      <button
                        className="button copy-primary"
                        onClick={() =>
                          void copy(selected.number, "Card number")
                        }
                      >
                        {copied === "Card number" ? (
                          <Check size={16} />
                        ) : (
                          <Copy size={16} />
                        )}
                        Copy card number
                      </button>
                      <p className="clipboard-note">
                        Copied details can be read by other apps.
                        <br />
                        Clear your clipboard after use.
                      </p>
                      {mode === "open" && (
                        <button
                          className="delete-card text-button"
                          onClick={() => setDeleting(selected)}
                        >
                          <Trash2 size={14} />
                          Delete card
                        </button>
                      )}
                    </>
                  ) : (
                    <div className="no-selection">
                      <CreditCard size={30} />
                      <h3>Your next everyday essential.</h3>
                      <p>Add a card to see its details here.</p>
                    </div>
                  )}
                </aside>
              </div>
              <section className="reassurance-band">
                <div className="reassurance-symbol">
                  <ShieldCheck size={31} strokeWidth={1.3} />
                </div>
                <div>
                  <h3>Peace of mind, built in.</h3>
                  <p>Your wallet is personal. We intend to keep it that way.</p>
                </div>
                <div className="reassurance-tags">
                  <span>
                    <Check size={14} />
                    Encrypted cloud storage
                  </span>
                  <span>
                    <Check size={14} />
                    No tracking
                  </span>
                </div>
                <button
                  className="icon-button"
                  aria-label="Open privacy and vault settings"
                  onClick={() => setSettings(true)}
                >
                  <ArrowRight size={20} />
                </button>
              </section>
              <footer className="page-footer">
                <span>A lighter way to carry your cards.</span>
                <span>
                  Made for your everyday.<span className="tiny-brand">pv.</span>
                </span>
              </footer>
            </main>
          </div>
        </div>
      )}
      {auth && (
        <Modal
          title={
            auth === "create"
              ? "A private place for your cards."
              : auth === "restore"
                ? "Restore your vault"
                : "Welcome back."
          }
          onClose={closeAuth}
        >
          <div className="dialog-symbol">
            <LockKeyhole size={26} />
          </div>
          <p className="muted">
            {auth === "create"
              ? "Choose a unique master password, different from your account password. Only encrypted card data is uploaded. Your master password cannot be recovered. This unaudited prototype is for test cards."
              : auth === "restore"
                ? "Enter the backup master password. This replaces the cloud vault for this account on all devices after successful decryption. Keep your original backup."
                : "Enter your master password. The latest encrypted vault will be fetched from your account."}
          </p>
          <form onSubmit={authenticate} className="form-stack">
            <label>
              Master password
              <input
                type="password"
                autoComplete={
                  auth === "create" ? "new-password" : "current-password"
                }
                required
                minLength={auth === "create" ? 12 : 1}
                maxLength={256}
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                placeholder={
                  auth === "create"
                    ? "At least 12 characters"
                    : "Your master password"
                }
                disabled={busy}
              />
            </label>
            {auth === "create" && (
              <label>
                Confirm password
                <input
                  type="password"
                  autoComplete="new-password"
                  required
                  value={confirmation}
                  onChange={(event) => setConfirmation(event.target.value)}
                  disabled={busy}
                />
              </label>
            )}
            {error && (
              <p className="form-error" role="alert">
                {error}
              </p>
            )}
            <button className="button primary full" disabled={busy}>
              {busy
                ? "Securing your vault..."
                : auth === "create"
                  ? "Create my vault"
                  : auth === "restore"
                    ? "Unlock & restore"
                    : "Unlock vault"}
              <ArrowRight size={17} />
            </button>
          </form>
        </Modal>
      )}
      {editing && (
        <Modal
          title={editing === "new" ? "A new addition." : "Edit your card"}
          onClose={() => {
            if (!busy) {
              setEditing(null);
              setError("");
            }
          }}
        >
          <form className="form-stack" onSubmit={saveCard} ref={cardForm}>
            {editing === "new" && (
              <CardScanner
                onApply={applyScannedCard}
                onActiveChange={setScanning}
              />
            )}
            <div className="form-row">
              <label>
                Card nickname
                <input
                  name="name"
                  required
                  maxLength={60}
                  defaultValue={editing === "new" ? "" : editing.name}
                  placeholder="Everyday essentials"
                  autoComplete="off"
                />
              </label>
              <label>
                Bank / issuer
                <input
                  name="bank"
                  required
                  maxLength={60}
                  defaultValue={editing === "new" ? "" : editing.bank}
                  placeholder="Your bank"
                  autoComplete="off"
                />
              </label>
            </div>
            <label>
              Name on card
              <input
                name="holder"
                required
                maxLength={80}
                defaultValue={editing === "new" ? "" : editing.holder}
                autoComplete="off"
                data-1p-ignore
                data-lpignore="true"
              />
            </label>
            <div className="form-row card-number-row">
              <label>
                Card number
                <input
                  name="number"
                  required
                  inputMode="numeric"
                  maxLength={23}
                  defaultValue={editing === "new" ? "" : editing.number}
                  placeholder="0000 0000 0000 0000"
                  autoComplete="off"
                  data-1p-ignore
                  data-lpignore="true"
                />
              </label>
              <label>
                Expiry
                <input
                  name="expiry"
                  required
                  inputMode="numeric"
                  maxLength={5}
                  defaultValue={editing === "new" ? "" : editing.expiry}
                  placeholder="MM/YY"
                  autoComplete="off"
                />
              </label>
            </div>
            <label>
              Billing address <span className="optional">(optional)</span>
              <textarea
                name="billingAddress"
                rows={2}
                maxLength={500}
                defaultValue={editing === "new" ? "" : editing.billingAddress}
                autoComplete="off"
              />
            </label>
            <fieldset className="color-options">
              <legend>Card colour</legend>
              {(["forest", "rose", "ink", "gold"] as const).map((color) => (
                <label
                  key={color}
                  className={`color-choice ${color}`}
                  title={color}
                >
                  <input
                    type="radio"
                    name="color"
                    value={color}
                    defaultChecked={
                      editing === "new"
                        ? color === "forest"
                        : editing.color === color
                    }
                  />
                  <span className="visually-hidden">{color}</span>
                  <Check size={16} />
                </label>
              ))}
            </fieldset>
            <div className="inline-advisory">
              <ShieldCheck size={16} />
              No CVV, PIN, or online banking passwords.
            </div>
            {error && (
              <p role="alert" className="form-error">
                {error}
              </p>
            )}
            <button className="button primary full" disabled={busy || scanning}>
              {busy ? "Saving to cloud..." : "Save card"}
              <LockKeyhole size={16} />
            </button>
          </form>
        </Modal>
      )}
      {settings && (
        <Modal
          title="Your vault, your rules."
          onClose={() => setSettings(false)}
        >
          <div className="settings-status">
            <ShieldCheck size={24} />
            <div>
              <strong>
                {mode === "demo" ? "Demo mode" : "AES-256-GCM encryption"}
              </strong>
              <p>
                {mode === "demo"
                  ? "No personal vault has been created."
                  : "Encrypted on-device; confirmed in your cloud account."}
              </p>
            </div>
          </div>
          <label className="setting-row biometric-setting">
            <span>
              <strong>
                <Fingerprint size={16} />
                Biometric vault unlocking
              </strong>
              <small>
                {!biometrics.supported
                  ? "Requires the native Android APK; browsers use the master password."
                  : !biometrics.available
                    ? "Enroll a strong biometric in Android settings."
                    : "Protected by Android Keystore on this device."}
              </small>
            </span>
            <input
              type="checkbox"
              role="switch"
              aria-label="Biometric vault unlocking"
              checked={biometrics.enrolled}
              disabled={
                busy ||
                mode !== "open" ||
                !biometrics.supported ||
                (!biometrics.available && !biometrics.enrolled)
              }
              onChange={(event) => {
                if (event.target.checked) {
                  setBiometricError("");
                  setBiometricPassword("");
                  setSettings(false);
                  setBiometricEnrollment(true);
                } else void disableBiometrics();
              }}
            />
          </label>
          {biometrics.supported && !biometrics.enrolled && (
            <button
              className="text-button"
              disabled={busy}
              onClick={() => void disableBiometrics()}
            >
              <Trash2 size={14} />
              Clear this account's old biometric keys
            </button>
          )}
          <div className="cloud-account">
            {account ? (
              <>
                Signed in as <strong>{account.email}</strong>
                <br />
                {cloudVault
                  ? `Last confirmed: ${new Date(cloudVault.updatedAt).toLocaleString()} · revision ${cloudVault.revision}`
                  : "No cloud vault created yet."}
                <div className="cloud-actions">
                  <button
                    className="text-button"
                    onClick={refreshCloud}
                    disabled={busy}
                  >
                    <RefreshCw size={15} />
                    Refresh from cloud
                  </button>
                  <button
                    className="text-button"
                    disabled={busy}
                    onClick={() => {
                      lock();
                      onSignOut();
                    }}
                  >
                    <LogOut size={15} />
                    Sign out
                  </button>
                </div>
              </>
            ) : (
              <button className="button primary" onClick={onSignIn}>
                Sign in for cloud storage
                <ArrowRight size={16} />
              </button>
            )}
          </div>
          <label className="setting-row">
            <span>
              <strong>Auto-lock</strong>
              <small>After inactivity; 1 minute when hidden</small>
            </span>
            <select
              value={lockMinutes}
              onChange={(event) => setLockMinutes(Number(event.target.value))}
            >
              <option value={1}>1 minute</option>
              <option value={5}>5 minutes</option>
              <option value={15}>15 minutes</option>
            </select>
          </label>
          <div className="settings-actions">
            <button
              className="button"
              disabled={mode !== "open"}
              onClick={exportBackup}
            >
              <ArrowDownToLine size={17} />
              Export encrypted backup
            </button>
            <button
              className="button"
              onClick={() => fileInput.current?.click()}
            >
              <Upload size={17} />
              Restore from backup
            </button>
            {hasLegacyVault && (
              <button className="button" onClick={migrateLegacyVault}>
                <Upload size={17} />
                Migrate browser-only vault
              </button>
            )}
            {installPrompt && (
              <button
                className="button"
                onClick={async () => {
                  await installPrompt.prompt();
                  setInstallPrompt(null);
                }}
              >
                <ArrowDownToLine size={17} />
                Install Pocket Vault
              </button>
            )}
          </div>
          <div className="security-disclosure">
            <h3>A few things worth knowing</h3>
            <p>
              Clearing browser data signs you out but does not delete a
              confirmed cloud vault. Sign in and unlock again on any device.
              Keep encrypted backups: your master password cannot be recovered.
            </p>
            <p>
              Clipboard contents may be available to other apps and clipboard
              history. Automatic clipboard clearing is not reliable in browsers.
            </p>
            <p>
              This is an unaudited prototype, not a certified payment vault. Use
              test cards until an independent security review. HTTPS is required
              outside localhost.
            </p>
            <p>
              Native Android builds support opt-in biometric vault unlocking.
              Browsers and PWABuilder APKs still require the master password.
              Native autofill is not included. Cloud data is refreshed on unlock
              or manual refresh. A connection is required to read or save your
              vault; offline edits are disabled.
            </p>
          </div>
        </Modal>
      )}
      {biometricEnrollment && (
        <Modal
          title="Enable biometric vault unlocking"
          onClose={() => {
            if (!busy) {
              setBiometricEnrollment(false);
              setBiometricPassword("");
              setBiometricError("");
            }
          }}
        >
          <p className="muted">
            Re-enter your master password, then authenticate with Android
            biometrics. A protected key stays only on this device. Keep your
            master password for recovery and other devices.
          </p>
          <form className="form-stack" onSubmit={enrollBiometrics}>
            <label>
              Master password
              <input
                type="password"
                autoComplete="current-password"
                required
                maxLength={256}
                value={biometricPassword}
                disabled={busy}
                onChange={(event) => setBiometricPassword(event.target.value)}
              />
            </label>
            {biometricError && (
              <p className="form-error" role="alert">
                {biometricError}
              </p>
            )}
            <button className="button primary full" disabled={busy}>
              <Fingerprint size={17} />
              {busy ? "Authenticating..." : "Enable on this device"}
            </button>
          </form>
        </Modal>
      )}
      {deleting && (
        <Modal title="Remove this card?" onClose={() => setDeleting(null)}>
          <p className="muted">
            {deleting.name} ending {deleting.number.slice(-4)} will be removed
            from this vault. Existing backups will still contain it.
          </p>
          <div className="dialog-actions">
            <button
              className="button"
              disabled={busy}
              onClick={() => setDeleting(null)}
            >
              Cancel
            </button>
            <button
              className="button danger"
              disabled={busy}
              onClick={async () => {
                if (
                  await persist(cards.filter((card) => card.id !== deleting.id))
                ) {
                  setDeleting(null);
                  setRevealed(false);
                  notify("Card removed.");
                }
              }}
            >
              <Trash2 size={16} />
              Delete card
            </button>
          </div>
        </Modal>
      )}
      {toast && (
        <div className="toast" role="status">
          <Check size={17} />
          <span>{toast}</span>
          <button
            aria-label="Dismiss notification"
            onClick={() => setToast("")}
          >
            <X size={16} />
          </button>
        </div>
      )}
    </>
  );
}

export default App;
