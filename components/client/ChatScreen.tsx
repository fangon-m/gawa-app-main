import { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  Image,
  KeyboardAvoidingView,
  Platform,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { SafeAreaView } from "react-native-safe-area-context";
import { ArrowLeft, Check, CheckCheck, Send } from "lucide-react-native";
import { getSupabaseClient } from "../../lib/supabase";

const NAVY = "#282C3E";
const SLATE = "#4E5D7B";
const TEXT = "#F4F5F8";
const MUTED = "#A6ADBD";
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type ChatProfile = {
  id: string;
  first_name: string | null;
  last_name: string | null;
  role: string | null;
  profile_image_url: string | null;
};

type ChatMessage = {
  message_id: string;
  sender_id: string;
  receiver_id: string;
  message_text: string;
  message_hash: string;
  created_at: string;
  delivered_at: string | null;
  read_at: string | null;
};

function getProfileName(profile: ChatProfile) {
  return `${profile.first_name ?? ""} ${profile.last_name ?? ""}`.trim() || "Gawa user";
}

function formatMessageTime(value: string) {
  return new Date(value).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

export default function ChatScreen() {
  const { userId } = useLocalSearchParams<{ userId: string }>();
  const { width } = useWindowDimensions();
  const scale = Math.min(Math.max(width / 390, 0.88), 1.15);
  const styles = createStyles(scale);
  const listRef = useRef<FlatList<ChatMessage>>(null);
  const [currentUserId, setCurrentUserId] = useState<string | null>(null);
  const [profile, setProfile] = useState<ChatProfile | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [draft, setDraft] = useState("");
  const [isLoading, setIsLoading] = useState(true);
  const [isSending, setIsSending] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const loadChat = useCallback(async () => {
    if (!userId || !UUID_PATTERN.test(userId)) {
      setErrorMessage("This chat has an invalid user.");
      setIsLoading(false);
      return;
    }

    setIsLoading(true);
    setErrorMessage(null);
    try {
      const supabase = getSupabaseClient();
      const {
        data: { user },
        error: authError,
      } = await supabase.auth.getUser();

      if (authError) throw authError;
      if (!user) throw new Error("Sign in to view messages.");
      if (user.id === userId) throw new Error("You cannot start a chat with yourself.");

      const { error: deliveryError } = await supabase
        .from("messages")
        .update({ delivered_at: new Date().toISOString() })
        .eq("sender_id", userId)
        .eq("receiver_id", user.id)
        .is("delivered_at", null);

      if (deliveryError) throw deliveryError;

      const [profileResult, sentResult, receivedResult] = await Promise.all([
        supabase
          .from("users_table")
          .select("id, first_name, last_name, role, profile_image_url")
          .eq("id", userId)
          .single(),
        supabase
          .from("messages")
          .select("message_id, sender_id, receiver_id, message_text, message_hash, created_at, delivered_at, read_at")
          .eq("sender_id", user.id)
          .eq("receiver_id", userId)
          .order("created_at", { ascending: true })
          .limit(200),
        supabase
          .from("messages")
          .select("message_id, sender_id, receiver_id, message_text, message_hash, created_at, delivered_at, read_at")
          .eq("sender_id", userId)
          .eq("receiver_id", user.id)
          .order("created_at", { ascending: true })
          .limit(200),
      ]);

      if (profileResult.error) throw profileResult.error;
      if (sentResult.error) throw sentResult.error;
      if (receivedResult.error) throw receivedResult.error;

      const chatMessages = [
        ...((sentResult.data ?? []) as ChatMessage[]),
        ...((receivedResult.data ?? []) as ChatMessage[]),
      ].sort((left, right) => left.created_at.localeCompare(right.created_at));
      setCurrentUserId(user.id);
      setProfile(profileResult.data as ChatProfile);
      setMessages(chatMessages);
    } catch (error) {
      console.error("Failed to load chat:", error);
      setErrorMessage(
        error instanceof Error ? error.message : "Could not load this chat. Please try again."
      );
    } finally {
      setIsLoading(false);
    }
  }, [userId]);

  useEffect(() => {
    void loadChat();
  }, [loadChat]);

  useEffect(() => {
    if (messages.length > 0) {
      requestAnimationFrame(() => listRef.current?.scrollToEnd({ animated: false }));
    }
  }, [messages]);

  useEffect(() => {
    const unreadMessageIds = messages
      .filter(
        (message) =>
          message.receiver_id === currentUserId &&
          message.delivered_at !== null &&
          message.read_at === null
      )
      .map((message) => message.message_id);

    if (unreadMessageIds.length === 0) return;

    let cancelled = false;
    void (async () => {
      try {
        const readAt = new Date().toISOString();
        const supabase = getSupabaseClient();
        const { error } = await supabase
          .from("messages")
          .update({ delivered_at: readAt, read_at: readAt })
          .in("message_id", unreadMessageIds)
          .is("read_at", null);

        if (error) throw error;
        if (!cancelled) {
          setMessages((currentMessages) =>
            currentMessages.map((message) =>
              unreadMessageIds.includes(message.message_id)
                ? { ...message, delivered_at: readAt, read_at: readAt }
                : message
            )
          );
        }
      } catch (error) {
        console.error("Failed to mark chat messages as read:", error);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [currentUserId, messages]);

  useEffect(() => {
    if (!currentUserId || !userId) return;

    const supabase = getSupabaseClient();
    const channel = supabase
      .channel(`chat-messages-${currentUserId}-${userId}`)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "messages",
          filter: `sender_id=eq.${currentUserId}`,
        },
        (payload) => {
          if (payload.eventType !== "UPDATE") return;
          const updatedMessage = payload.new as ChatMessage;
          if (updatedMessage.receiver_id !== userId) return;
          setMessages((currentMessages) =>
            currentMessages.map((message) =>
              message.message_id === updatedMessage.message_id
                ? { ...message, delivered_at: updatedMessage.delivered_at, read_at: updatedMessage.read_at }
                : message
            )
          );
        }
      )
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "messages",
          filter: `receiver_id=eq.${currentUserId}`,
        },
        (payload) => {
          const incomingMessage = payload.new as ChatMessage;
          if (incomingMessage.sender_id !== userId) return;
          setMessages((currentMessages) =>
            currentMessages.some((message) => message.message_id === incomingMessage.message_id)
              ? currentMessages.map((message) =>
                  message.message_id === incomingMessage.message_id
                    ? { ...message, ...incomingMessage }
                    : message
                )
              : [...currentMessages, incomingMessage].sort((left, right) =>
                  left.created_at.localeCompare(right.created_at)
                )
          );
          void (async () => {
            const { data, error } = await supabase
              .from("messages")
              .update({ delivered_at: new Date().toISOString() })
              .eq("message_id", incomingMessage.message_id)
              .is("delivered_at", null)
              .select("message_id, sender_id, receiver_id, message_text, message_hash, created_at, delivered_at, read_at")
              .maybeSingle();

            if (error) {
              console.error("Failed to mark message as delivered:", error);
              return;
            }

            if (!data) return;
            const deliveredMessage = data as ChatMessage;
            setMessages((currentMessages) =>
              currentMessages.map((message) =>
                message.message_id === deliveredMessage.message_id
                  ? { ...message, delivered_at: deliveredMessage.delivered_at }
                  : message
              )
            );
          })();
        }
      )
      .subscribe((status, error) => {
        if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
          console.error("Chat message updates subscription failed:", error ?? status);
        }
      });

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [currentUserId, userId]);

  const sendMessage = async () => {
    const messageText = draft.trim();
    if (!messageText || !currentUserId || !userId || isSending) return;

    setIsSending(true);
    setErrorMessage(null);
    try {
      const supabase = getSupabaseClient();
      const { data, error } = await supabase
        .from("messages")
        .insert({
          sender_id: currentUserId,
          receiver_id: userId,
          message_text: messageText,
        })
        .select("message_id, sender_id, receiver_id, message_text, message_hash, created_at, delivered_at, read_at")
        .single();

      if (error) throw error;
      setMessages((currentMessages) => [...currentMessages, data as ChatMessage]);
      setDraft("");
    } catch (error) {
      console.error("Failed to send message:", error);
      setErrorMessage(
        error instanceof Error ? error.message : "Could not send your message. Please try again."
      );
    } finally {
      setIsSending(false);
    }
  };

  const renderMessage = ({ item }: { item: ChatMessage }) => {
    const sentByMe = item.sender_id === currentUserId;
    return (
      <View style={[styles.messageRow, sentByMe ? styles.sentRow : styles.receivedRow]}>
        <View style={[styles.messageBubble, sentByMe ? styles.sentBubble : styles.receivedBubble]}>
          <Text style={[styles.messageText, sentByMe && styles.sentMessageText]}>
            {item.message_text}
          </Text>
          <View style={styles.messageStatusRow}>
            <Text style={[styles.messageTime, sentByMe && styles.sentMessageTime]}>
              {formatMessageTime(item.created_at)}
            </Text>
            {sentByMe && (
              item.read_at ? (
                <CheckCheck size={14 * scale} color="#63B3FF" strokeWidth={2} />
              ) : item.delivered_at ? (
                <CheckCheck size={14 * scale} color="#0B2D5C" strokeWidth={2} />
              ) : (
                <Check size={14 * scale} color="#FFFFFF" opacity={0.65} strokeWidth={1.8} />
              )
            )}
          </View>
        </View>
      </View>
    );
  };

  return (
    <SafeAreaView style={styles.safeArea} edges={["top", "bottom"]}>
      <StatusBar barStyle="light-content" backgroundColor={NAVY} />
      <KeyboardAvoidingView
        style={styles.screen}
        behavior={Platform.OS === "ios" ? "padding" : "height"}
        keyboardVerticalOffset={Platform.OS === "ios" ? 8 : 0}
      >
        <View style={styles.topBar}>
          <TouchableOpacity
            style={styles.backButton}
            onPress={() => router.back()}
            activeOpacity={0.75}
            accessibilityRole="button"
            accessibilityLabel="Back to chats"
          >
            <ArrowLeft size={22 * scale} color={TEXT} />
          </TouchableOpacity>
          {profile?.profile_image_url ? (
            <Image
              source={{ uri: profile.profile_image_url }}
              style={styles.headerAvatar}
              resizeMode="cover"
            />
          ) : (
            <View style={[styles.headerAvatar, styles.avatarFallback]}>
              <Text style={styles.avatarInitials}>
                {`${profile?.first_name?.[0] ?? ""}${profile?.last_name?.[0] ?? ""}`.toUpperCase() || "?"}
              </Text>
            </View>
          )}
          <View style={styles.headerDetails}>
            <Text style={styles.headerName} numberOfLines={1}>
              {profile ? getProfileName(profile) : "Chat"}
            </Text>
            <Text style={styles.headerRole} numberOfLines={1}>
              {profile?.role?.trim() || "Gawa member"}
            </Text>
          </View>
        </View>

        {isLoading ? (
          <View style={styles.stateContainer}>
            <ActivityIndicator color={TEXT} />
          </View>
        ) : (
          <FlatList
            ref={listRef}
            data={messages}
            renderItem={renderMessage}
            keyExtractor={(item) => item.message_id}
            contentContainerStyle={styles.messageList}
            keyboardShouldPersistTaps="handled"
            ListEmptyComponent={
              <Text style={styles.emptyText}>Send a message to start this conversation.</Text>
            }
          />
        )}

        {errorMessage && <Text style={styles.errorText}>{errorMessage}</Text>}

        <View style={styles.composer}>
          <TextInput
            value={draft}
            onChangeText={setDraft}
            placeholder="Message"
            placeholderTextColor={MUTED}
            style={styles.messageInput}
            multiline
            maxLength={10000}
            accessibilityLabel="Message"
          />
          <TouchableOpacity
            style={[styles.sendButton, (!draft.trim() || isSending) && styles.disabledSendButton]}
            onPress={() => void sendMessage()}
            disabled={!draft.trim() || isSending}
            activeOpacity={0.75}
            accessibilityRole="button"
            accessibilityLabel="Send message"
          >
            {isSending ? (
              <ActivityIndicator size="small" color={TEXT} />
            ) : (
              <Send size={20 * scale} color={TEXT} />
            )}
          </TouchableOpacity>
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

function createStyles(scale: number) {
  const avatarSize = Math.round(42 * scale);
  return StyleSheet.create({
    safeArea: {
      flex: 1,
      backgroundColor: NAVY,
    },
    screen: {
      flex: 1,
      backgroundColor: NAVY,
    },
    topBar: {
      minHeight: Math.round(64 * scale),
      paddingHorizontal: Math.round(16 * scale),
      flexDirection: "row",
      alignItems: "center",
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: SLATE,
      gap: Math.round(12 * scale),
    },
    backButton: {
      width: Math.round(38 * scale),
      height: Math.round(38 * scale),
      alignItems: "center",
      justifyContent: "center",
    },
    headerAvatar: {
      width: avatarSize,
      height: avatarSize,
      borderRadius: avatarSize / 2,
      backgroundColor: SLATE,
    },
    avatarFallback: {
      alignItems: "center",
      justifyContent: "center",
    },
    avatarInitials: {
      color: TEXT,
      fontSize: 15 * scale,
      fontWeight: "600",
    },
    headerDetails: {
      flex: 1,
      gap: Math.round(3 * scale),
    },
    headerName: {
      color: TEXT,
      fontSize: 16 * scale,
      fontWeight: "600",
    },
    headerRole: {
      color: MUTED,
      fontSize: 12 * scale,
      textTransform: "capitalize",
    },
    messageList: {
      flexGrow: 1,
      justifyContent: "flex-end",
      paddingHorizontal: Math.round(16 * scale),
      paddingVertical: Math.round(16 * scale),
    },
    messageRow: {
      flexDirection: "row",
      marginBottom: Math.round(10 * scale),
    },
    sentRow: {
      justifyContent: "flex-end",
    },
    receivedRow: {
      justifyContent: "flex-start",
    },
    messageBubble: {
      maxWidth: "82%",
      paddingHorizontal: Math.round(13 * scale),
      paddingTop: Math.round(9 * scale),
      paddingBottom: Math.round(6 * scale),
      borderRadius: Math.round(16 * scale),
    },
    sentBubble: {
      backgroundColor: "#E87B3E",
      borderBottomRightRadius: Math.round(5 * scale),
    },
    receivedBubble: {
      backgroundColor: SLATE,
      borderBottomLeftRadius: Math.round(5 * scale),
    },
    messageText: {
      color: TEXT,
      fontSize: 15 * scale,
      lineHeight: 21 * scale,
    },
    sentMessageText: {
      color: "#FFFFFF",
    },
    messageTime: {
      color: MUTED,
      fontSize: 10 * scale,
    },
    sentMessageTime: {
      color: "#F7DED0",
    },
    messageStatusRow: {
      alignSelf: "flex-end",
      marginTop: Math.round(4 * scale),
      flexDirection: "row",
      alignItems: "center",
      gap: Math.round(3 * scale),
    },
    emptyText: {
      alignSelf: "center",
      marginVertical: Math.round(18 * scale),
      color: MUTED,
      fontSize: 14 * scale,
      textAlign: "center",
    },
    stateContainer: {
      flex: 1,
      alignItems: "center",
      justifyContent: "center",
    },
    errorText: {
      marginHorizontal: Math.round(16 * scale),
      marginBottom: Math.round(8 * scale),
      color: "#FFB3A7",
      fontSize: 13 * scale,
    },
    composer: {
      minHeight: Math.round(58 * scale),
      paddingHorizontal: Math.round(14 * scale),
      paddingVertical: Math.round(8 * scale),
      flexDirection: "row",
      alignItems: "flex-end",
      gap: Math.round(10 * scale),
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: SLATE,
    },
    messageInput: {
      flex: 1,
      maxHeight: Math.round(120 * scale),
      paddingHorizontal: Math.round(13 * scale),
      paddingVertical: Math.round(10 * scale),
      borderRadius: Math.round(20 * scale),
      backgroundColor: SLATE,
      color: TEXT,
      fontSize: 15 * scale,
    },
    sendButton: {
      width: Math.round(42 * scale),
      height: Math.round(42 * scale),
      borderRadius: Math.round(21 * scale),
      backgroundColor: "#E87B3E",
      alignItems: "center",
      justifyContent: "center",
    },
    disabledSendButton: {
      opacity: 0.55,
    },
  });
}
