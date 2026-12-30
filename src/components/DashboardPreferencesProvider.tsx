"use client";

import React, { createContext, useCallback, useContext, useEffect, useState } from "react";

export interface RecentTickerItem {
  ticker: string;
  name?: string;
  visitedAt: number;
}

export interface AlertLogItem {
  id: string;
  alert_id: string | null;
  ticker: string;
  metric_type: string;
  message: string;
  observed_value: number | null;
  threshold_value: number | null;
  is_read: boolean;
  triggered_at: string;
}

interface DashboardPreferencesContextValue {
  businessOwnerMode: boolean;
  toggleBusinessOwnerMode: () => void;
  setBusinessOwnerMode: (v: boolean) => void;
  privacyMode: boolean;
  togglePrivacyMode: () => void;
  setPrivacyMode: (v: boolean) => void;
  recentTickers: RecentTickerItem[];
  recordVisitedTicker: (ticker: string, name?: string) => void;
  unreadAlertsCount: number;
  alertLogs: AlertLogItem[];
  refreshAlertLogs: () => Promise<void>;
  markAllAlertsRead: () => Promise<void>;
}

const DashboardPreferencesContext = createContext<DashboardPreferencesContextValue>({
  businessOwnerMode: false,
  toggleBusinessOwnerMode: () => {},
  setBusinessOwnerMode: () => {},
  privacyMode: false,
  togglePrivacyMode: () => {},
  setPrivacyMode: () => {},
  recentTickers: [],
  recordVisitedTicker: () => {},
  unreadAlertsCount: 0,
  alertLogs: [],
  refreshAlertLogs: async () => {},
  markAllAlertsRead: async () => {},
});

const OWNER_KEY = "tamin-owner-mode";
const PRIVACY_KEY = "tamin-privacy-mode";
const RECENT_KEY = "tamin-recent-tickers";

export function DashboardPreferencesProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const [businessOwnerMode, setOwnerState] = useState(false);
  const [privacyMode, setPrivacyState] = useState(false);
  const [recentTickers, setRecentTickers] = useState<RecentTickerItem[]>([]);
  const [alertLogs, setAlertLogs] = useState<AlertLogItem[]>([]);

  useEffect(() => {
    try {
      if (localStorage.getItem(OWNER_KEY) === "1") {
        setOwnerState(true);
      }
      if (localStorage.getItem(PRIVACY_KEY) === "1") {
        setPrivacyState(true);
      }
      const rawRecent = localStorage.getItem(RECENT_KEY);
      if (rawRecent) {
        const parsed = JSON.parse(rawRecent);
        if (Array.isArray(parsed)) {
          setRecentTickers(parsed.slice(0, 10));
        }
      }
    } catch {
      // ignore storage errors
    }
  }, []);

  const refreshAlertLogs = useCallback(async () => {
    try {
      const res = await fetch("/api/alerts?logs=1");
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data.logs)) {
          setAlertLogs(data.logs);
        }
      }
    } catch {
      // ignore network error
    }
  }, []);

  useEffect(() => {
    void refreshAlertLogs();
  }, [refreshAlertLogs]);

  const setBusinessOwnerMode = useCallback((v: boolean) => {
    setOwnerState(v);
    try {
      localStorage.setItem(OWNER_KEY, v ? "1" : "0");
    } catch {
      // ignore
    }
  }, []);

  const toggleBusinessOwnerMode = useCallback(() => {
    setOwnerState((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(OWNER_KEY, next ? "1" : "0");
      } catch {
        // ignore
      }
      return next;
    });
  }, []);

  const setPrivacyMode = useCallback((v: boolean) => {
    setPrivacyState(v);
    try {
      localStorage.setItem(PRIVACY_KEY, v ? "1" : "0");
    } catch {
      // ignore
    }
  }, []);

  const togglePrivacyMode = useCallback(() => {
    setPrivacyState((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(PRIVACY_KEY, next ? "1" : "0");
      } catch {
        // ignore
      }
      return next;
    });
  }, []);

  const recordVisitedTicker = useCallback((ticker: string, name?: string) => {
    const clean = ticker.trim().toUpperCase();
    if (!clean) return;
    setRecentTickers((prev) => {
      const filtered = prev.filter((item) => item.ticker !== clean);
      const next: RecentTickerItem[] = [
        { ticker: clean, name, visitedAt: Date.now() },
        ...filtered,
      ].slice(0, 10);
      try {
        localStorage.setItem(RECENT_KEY, JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
  }, []);

  const markAllAlertsRead = useCallback(async () => {
    setAlertLogs((prev) => prev.map((l) => ({ ...l, is_read: true })));
    try {
      await fetch("/api/alerts", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ markAllRead: true }),
      });
    } catch {
      // ignore
    }
  }, []);

  const unreadAlertsCount = alertLogs.filter((l) => !l.is_read).length;

  return (
    <DashboardPreferencesContext.Provider
      value={{
        businessOwnerMode,
        toggleBusinessOwnerMode,
        setBusinessOwnerMode,
        privacyMode,
        togglePrivacyMode,
        setPrivacyMode,
        recentTickers,
        recordVisitedTicker,
        unreadAlertsCount,
        alertLogs,
        refreshAlertLogs,
        markAllAlertsRead,
      }}
    >
      {children}
    </DashboardPreferencesContext.Provider>
  );
}

export function useDashboardPreferences() {
  return useContext(DashboardPreferencesContext);
}
