import { router, Stack } from "expo-router";
import { useFonts } from "expo-font";
import * as SplashScreen from "expo-splash-screen";
import { useEffect, useRef, useState } from "react";
import {
  Modal,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { getSupabaseClient } from "../lib/supabase";
import { enforceUserSuspension } from "../lib/suspension";
import {
  AccountPrompt,
  resolveAccountPrompt,
  subscribeToAccountPrompt,
} from "../lib/accountPrompt";

SplashScreen.preventAutoHideAsync();

export default function RootLayout() {
  const [isCheckingSession, setIsCheckingSession] = useState(true);
  const [accountPrompt, setAccountPrompt] = useState<AccountPrompt | null>(
    null,
  );
  const mustOpenLogin = useRef(false);
  const [fontsLoaded] = useFonts({
    "MirandaSans-Regular": require("../assets/fonts/MirandaSans-Regular.ttf"),
    "MirandaSans-Bold": require("../assets/fonts/MirandaSans-Bold.ttf"),
  });

  useEffect(() => {
    return subscribeToAccountPrompt(setAccountPrompt);
  }, []);

  useEffect(() => {
    if (fontsLoaded) {
      SplashScreen.hideAsync();
    }
  }, [fontsLoaded]);

  useEffect(() => {
    const supabase = getSupabaseClient();
    let currentUserId: string | null = null;
    let userChannel: ReturnType<typeof supabase.channel> | null = null;

    const watchUser = (userId: string | null) => {
      if (currentUserId === userId) return;
      currentUserId = userId;
      if (userChannel) {
        void supabase.removeChannel(userChannel);
        userChannel = null;
      }
      if (!userId) return;

      userChannel = supabase
        .channel(`user-suspension-${userId}`)
        .on(
          "postgres_changes",
          {
            event: "UPDATE",
            schema: "public",
            table: "users_table",
            filter: `id=eq.${userId}`,
          },
          (payload) => {
            if (
              String(payload.new.suspension_status ?? "")
                .trim()
                .toLowerCase() === "active" ||
              payload.new.account_status === "archived"
            ) {
              void enforceUserSuspension(userId).catch((error) => {
                console.error("Failed to enforce account suspension:", error);
              });
            }
          },
        )
        .subscribe();
    };

    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      const userId = session?.user.id ?? null;
      watchUser(userId);
      if (event === "SIGNED_OUT") {
        return;
      }
      if (userId && (event === "INITIAL_SESSION" || event === "TOKEN_REFRESHED")) {
        setIsCheckingSession(true);
        setTimeout(() => {
          void enforceUserSuspension(userId)
            .then((blocked) => {
              if (blocked) mustOpenLogin.current = true;
            })
            .catch((error) => {
              console.error("Failed to check account suspension:", error);
              mustOpenLogin.current = true;
            })
            .finally(() => setIsCheckingSession(false));
        }, 0);
      } else if (event === "INITIAL_SESSION" || event === "SIGNED_IN") {
        setIsCheckingSession(false);
      }
    });

    return () => {
      subscription.unsubscribe();
      if (userChannel) void supabase.removeChannel(userChannel);
    };
  }, []);

  useEffect(() => {
    if (mustOpenLogin.current && !isCheckingSession) {
      mustOpenLogin.current = false;
      router.replace("/login" as never);
    }
  }, [isCheckingSession]);

  if (!fontsLoaded) {
    return null;
  }

  return (
    <>
      {!isCheckingSession ? (
        <Stack screenOptions={{ headerShown: false }}>
          <Stack.Screen name="index" />
          <Stack.Screen name="onboarding" />
          <Stack.Screen name="role-select" />
          <Stack.Screen name="login" options={{ animation: "none" }} />
          <Stack.Screen name="signup-form" options={{ animation: "none" }} />
        </Stack>
      ) : null}
      <Modal visible={accountPrompt !== null} transparent animationType="fade">
        <View style={promptStyles.overlay}>
          <View style={promptStyles.card}>
            <Text style={promptStyles.title}>{accountPrompt?.title}</Text>
            <Text style={promptStyles.message}>{accountPrompt?.message}</Text>
            <View style={promptStyles.actions}>
              {accountPrompt?.cancelLabel ? (
                <TouchableOpacity
                  style={promptStyles.cancelButton}
                  onPress={() => resolveAccountPrompt(false)}
                  activeOpacity={0.85}
                >
                  <Text style={promptStyles.cancelText}>
                    {accountPrompt.cancelLabel}
                  </Text>
                </TouchableOpacity>
              ) : null}
              <TouchableOpacity
                style={promptStyles.confirmButton}
                onPress={() => resolveAccountPrompt(true)}
                activeOpacity={0.85}
              >
                <Text style={promptStyles.confirmText}>
                  {accountPrompt?.confirmLabel ?? "OK"}
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </>
  );
}

const promptStyles = StyleSheet.create({
  overlay: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 28,
    backgroundColor: "rgba(0, 0, 0, 0.5)",
  },
  card: {
    width: "100%",
    maxWidth: 380,
    padding: 22,
    borderRadius: 14,
    backgroundColor: "#FFFFFF",
  },
  title: {
    color: "#1A1A1A",
    fontSize: 17,
    fontWeight: "700",
    textAlign: "center",
  },
  message: {
    marginTop: 10,
    marginBottom: 18,
    color: "#7A7F8C",
    fontSize: 13,
    lineHeight: 19,
    textAlign: "center",
  },
  actions: {
    flexDirection: "column",
    gap: 10,
  },
  cancelButton: {
    width: "100%",
    minHeight: 42,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 14,
    borderWidth: 1,
    borderColor: "#D8DBE3",
    borderRadius: 8,
  },
  cancelText: {
    color: "#1A1A1A",
    fontSize: 13,
    fontWeight: "600",
  },
  confirmButton: {
    width: "100%",
    minHeight: 42,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 14,
    borderRadius: 8,
    backgroundColor: "#E87B3E",
  },
  confirmText: {
    color: "#FFFFFF",
    fontSize: 13,
    fontWeight: "700",
  },
});