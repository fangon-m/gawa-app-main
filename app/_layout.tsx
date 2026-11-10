import { router, Stack } from "expo-router";
import { useFonts } from "expo-font";
import * as SplashScreen from "expo-splash-screen";
import { useEffect, useRef, useState } from "react";
import { getSupabaseClient } from "../lib/supabase";
import { enforceUserSuspension } from "../lib/suspension";

SplashScreen.preventAutoHideAsync();

export default function RootLayout() {
  const [isCheckingSession, setIsCheckingSession] = useState(true);
  const mustOpenLogin = useRef(false);
  const [fontsLoaded] = useFonts({
    "MirandaSans-Regular": require("../assets/fonts/MirandaSans-Regular.ttf"),
    "MirandaSans-Bold": require("../assets/fonts/MirandaSans-Bold.ttf"),
  });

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
            if (String(payload.new.suspension_status ?? "").trim().toLowerCase() === "active") {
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

  if (!fontsLoaded || isCheckingSession) {
    return null;
  }

  return (
    <Stack screenOptions={{ headerShown: false }}>
      <Stack.Screen name="index" />
      <Stack.Screen name="onboarding" />
      <Stack.Screen name="role-select" />
      <Stack.Screen name="login" options={{ animation: "none" }} />
      <Stack.Screen name="signup-form" options={{ animation: "none" }} />
    </Stack>
  );
}