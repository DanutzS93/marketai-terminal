import React, { useState, useEffect } from 'react';
import { ShieldCheck, UserPlus, LogIn, Lock, User, KeyRound, Sparkles, CheckCircle2, AlertCircle, X } from 'lucide-react';
import { UserProfile } from '../types';

interface AuthModalProps {
  isOpen: boolean;
  onClose?: () => void;
  onAuthSuccess: (user: UserProfile, token: string) => void;
  lang: 'ro' | 'en';
}

export const AuthModal: React.FC<AuthModalProps> = ({
  isOpen,
  onClose,
  onAuthSuccess,
  lang,
}) => {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [inviteCode, setInviteCode] = useState('');
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  // Extract ?invite=... query param automatically on load
  useEffect(() => {
    try {
      const urlParams = new URLSearchParams(window.location.search);
      const inviteParam = urlParams.get('invite') || urlParams.get('code');
      if (inviteParam) {
        setInviteCode(inviteParam.trim());
      }
    } catch (e) {
      // ignore
    }
  }, []);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setSuccessMsg('');

    if (!username.trim() || !password.trim()) {
      setErrorMsg(
        lang === 'ro'
          ? 'Vă rugăm să introduceți utilizatorul și parola.'
          : 'Please enter both username and password.'
      );
      return;
    }

    if (mode === 'register' && !inviteCode.trim()) {
      setErrorMsg(
        lang === 'ro'
          ? 'Înregistrarea este permisă doar pe bază de invitație! Introduceți codul de invitație.'
          : 'Registration is invite-only! Please enter a valid invitation code.'
      );
      return;
    }

    setLoading(true);

    try {
      const endpoint = mode === 'register' ? '/api/auth/register' : '/api/auth/login';
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username: username.trim(),
          password: password.trim(),
          inviteCode: inviteCode.trim(),
        }),
      });

      const data = await res.json();

      if (res.ok && data.success && data.user && data.token) {
        try {
          localStorage.setItem('market_ai_auth_token', data.token);
          localStorage.setItem('market_ai_user_profile', JSON.stringify(data.user));
        } catch (e) {
          console.warn('Could not save auth session to localStorage:', e);
        }
        setSuccessMsg(
          mode === 'register'
            ? (lang === 'ro' ? 'Cont creat cu succes! Sincronizare în curs...' : 'Account created! Synchronizing...')
            : (lang === 'ro' ? 'Autentificare reușită!' : 'Login successful!')
        );
        setTimeout(() => {
          onAuthSuccess(data.user, data.token);
        }, 400);
      } else {
        setErrorMsg(data.error || (lang === 'ro' ? 'A apărut o eroare la autentificare.' : 'Authentication error.'));
      }
    } catch (err: any) {
      setErrorMsg(
        lang === 'ro'
          ? 'Eroare de rețea. Verificați conexiunea și încercați din nou.'
          : 'Network error. Please try again.'
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-[#070c13]/85 backdrop-blur-xl flex items-center justify-center p-4 overflow-y-auto animate-fadeIn">
      <div className="bg-gradient-to-b from-[#111b29] to-[#0b121d] border border-white/[0.10] rounded-3xl w-full max-w-md shadow-[0_28px_90px_rgba(0,0,0,0.65)] overflow-hidden relative text-slate-100">
        <div className="absolute top-0 right-0 w-44 h-44 bg-teal-400/[0.07] rounded-full blur-3xl pointer-events-none -mr-12 -mt-12" />
        <div className="absolute bottom-0 left-0 w-40 h-40 bg-slate-400/[0.04] rounded-full blur-3xl pointer-events-none -ml-10 -mb-10" />

        {/* Top Header Badge */}
        <div className="bg-[#111b29]/80 p-6 border-b border-white/[0.08] relative z-10">
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-3">
              <img src="/marketai-symbol.svg" alt="MarketAI" className="w-10 h-10 rounded-xl shadow-md" />
              <div>
                <h3 className="font-extrabold text-lg text-white tracking-tight flex items-center gap-1.5">
                  MARKET<span className="text-[#71d9c8]">AI</span>
                </h3>
                <span className="text-[10px] font-bold text-[#91e4d6] bg-teal-300/[0.08] px-2 py-0.5 rounded border border-teal-200/20 uppercase tracking-wide font-mono">
                  {lang === 'ro' ? 'SISTEM PE BAZĂ DE INVITAȚIE' : 'INVITE ONLY PLATFORM'}
                </span>
              </div>
            </div>
            {onClose && (
              <button
                onClick={onClose}
                className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 transition cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            )}
          </div>
          <p className="text-xs text-slate-300 leading-relaxed font-sans">
            {lang === 'ro'
              ? 'Conectează-te sau creează un cont securizat pe bază de invitație pentru a accesa semnalele AI sincronizate în cloud.'
              : 'Sign in or create an invite-only account to access cloud-synced AI trading signals.'}
          </p>
        </div>

        {/* Tab Selection */}
        <div className="grid grid-cols-2 p-1.5 bg-[#0a101a]/80 border-b border-white/[0.08] gap-1 relative z-10">
          <button
            onClick={() => {
              setMode('login');
              setErrorMsg('');
            }}
            className={`py-2.5 px-3 rounded-xl text-xs font-bold transition flex items-center justify-center gap-2 cursor-pointer ${
              mode === 'login'
                ? 'bg-[#1a302f] text-[#a2eadc] shadow-sm border border-[#71d9c8]/25'
                : 'text-slate-400 hover:text-slate-100 hover:bg-white/[0.04]'
            }`}
          >
            <LogIn className="w-4 h-4" />
            <span>{lang === 'ro' ? 'Conectare existentă' : 'Sign in'}</span>
          </button>

          <button
            onClick={() => {
              setMode('register');
              setErrorMsg('');
            }}
            className={`py-2.5 px-3 rounded-xl text-xs font-bold transition flex items-center justify-center gap-2 cursor-pointer ${
              mode === 'register'
                ? 'bg-[#1a302f] text-[#a2eadc] shadow-sm border border-[#71d9c8]/25'
                : 'text-slate-400 hover:text-slate-100 hover:bg-white/[0.04]'
            }`}
          >
            <UserPlus className="w-4 h-4" />
            <span>{lang === 'ro' ? 'Înregistrare (invitație)' : 'Register (invite)'}</span>
          </button>
        </div>

        {/* Form Body */}
        <form onSubmit={handleSubmit} className="p-6 space-y-4 relative z-10">
          {errorMsg && (
            <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs flex items-center gap-2 backdrop-blur-md">
              <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          {successMsg && (
            <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 text-xs flex items-center gap-2 backdrop-blur-md">
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
              <span>{successMsg}</span>
            </div>
          )}

          {/* Username Input */}
          <div>
            <label className="block text-xs font-semibold text-slate-300 mb-1.5 flex items-center gap-1.5">
              <User className="w-3.5 h-3.5 text-[#71d9c8]" />
              <span>{lang === 'ro' ? 'Nume Utilizator / Email:' : 'Username / Email:'}</span>
            </label>
            <input
              type="text"
              required
              placeholder={lang === 'ro' ? 'nume_utilizator' : 'username'}
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              className="w-full bg-[#0a101a] border border-white/[0.10] rounded-xl py-2.5 px-3.5 text-white font-mono text-sm focus:outline-none focus:border-[#71d9c8]/60 focus:ring-1 focus:ring-[#71d9c8]/20 transition placeholder:text-slate-600 shadow-inner"
            />
          </div>

          {/* Password Input */}
          <div>
            <label className="block text-xs font-semibold text-slate-300 mb-1.5 flex items-center gap-1.5">
              <Lock className="w-3.5 h-3.5 text-[#71d9c8]" />
              <span>{lang === 'ro' ? 'Parolă Cont:' : 'Account Password:'}</span>
            </label>
            <input
              type="password"
              required
              placeholder="••••••••"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full bg-[#0a101a] border border-white/[0.10] rounded-xl py-2.5 px-3.5 text-white font-mono text-sm focus:outline-none focus:border-[#71d9c8]/60 focus:ring-1 focus:ring-[#71d9c8]/20 transition placeholder:text-slate-600 shadow-inner"
            />
          </div>

          {/* Invite Code Input (For Register) */}
          {mode === 'register' && (
            <div className="bg-[#101a27] border border-white/[0.09] p-3.5 rounded-xl space-y-1.5 shadow-inner">
              <label className="block text-xs font-semibold text-slate-200 flex items-center gap-1.5">
                <KeyRound className="w-3.5 h-3.5 text-amber-400" />
                <span>{lang === 'ro' ? 'Cod de Invitație Acces VIP:' : 'VIP Invitation Code:'}</span>
              </label>
              <input
                type="text"
                required
                placeholder={lang === 'ro' ? 'Cod primit de la administrator' : 'Code provided by an administrator'}
                value={inviteCode}
                onChange={(e) => setInviteCode(e.target.value.toUpperCase())}
                className="w-full bg-[#0a101a] border border-white/[0.10] rounded-xl py-2 px-3 text-slate-100 font-mono text-sm uppercase focus:outline-none focus:border-[#71d9c8]/60 focus:ring-1 focus:ring-[#71d9c8]/20 transition placeholder:text-slate-600 shadow-inner"
              />
              <p className="text-[10px] text-slate-300 leading-tight">
                {lang === 'ro'
                  ? 'Introduceți codul de invitație activ primit de la administrator.'
                  : 'Enter the active invitation code provided by an administrator.'}
              </p>
            </div>
          )}

          {/* Submit Button */}
          <button
            type="submit"
            disabled={loading}
            className="w-full py-3 px-4 rounded-xl bg-gradient-to-r from-[#66cbbb] to-[#87dccd] hover:from-[#79d8ca] hover:to-[#9ce7da] text-[#0b1717] font-bold text-sm transition shadow-lg shadow-black/20 border border-[#a5f1e4]/25 flex items-center justify-center gap-2 disabled:opacity-50 mt-2 cursor-pointer"
          >
            {loading ? (
              <span className="animate-pulse">{lang === 'ro' ? 'Procesare...' : 'Processing...'}</span>
            ) : mode === 'register' ? (
              <>
                <UserPlus className="w-4 h-4" />
                <span>{lang === 'ro' ? 'Creează Contul pe Baza de Invitație' : 'Create Account with Invite'}</span>
              </>
            ) : (
              <>
                <LogIn className="w-4 h-4" />
                <span>{lang === 'ro' ? 'Conectare în Cont' : 'Sign In to Account'}</span>
              </>
            )}
          </button>

          <div className="pt-2 text-center text-[11px] text-slate-400 flex items-center justify-center gap-1.5">
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
            <span>
              {lang === 'ro'
                ? 'Datele și semnalele dvs. sunt stocate și securizate în Cloud'
                : 'Your data and signals are securely synchronized in Cloud'}
            </span>
          </div>
        </form>
      </div>
    </div>
  );
};
