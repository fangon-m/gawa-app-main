import { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  Image,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from "react-native";
import { router } from "expo-router";
import { useFocusEffect } from "expo-router/react-navigation";
import { SafeAreaView } from "react-native-safe-area-context";
import { Search, X } from "lucide-react-native";
import { getSupabaseClient } from "../lib/supabase";

const NAVY = "#282C3E";
const SEARCH_BG = "#4E5D7B";
const TEXT = "#F4F5F8";
const MUTED = "#A6ADBD";

type Contact = {
  id: string;
  first_name: string | null;
  last_name: string | null;
  role: string | null;
  profile_image_url: string | null;
  last_message_at?: string;
  last_message_text?: string;
  last_sender_id?: string;
  has_unread?: boolean;
};

type ConversationContact = Omit<
  Contact,
  "last_message_at" | "last_message_text" | "last_sender_id" | "has_unread"
>;
type ConversationSummary = {
  contact_id: string;
  last_message_at: string;
  last_message_text: string;
  last_sender_id: string;
  has_unread: boolean;
};
type UserSearchResult = Contact;

function getContactName(contact: Pick<Contact, "first_name" | "last_name">) {
  return `${contact.first_name ?? ""} ${contact.last_name ?? ""}`.trim() || "Gawa user";
}

export default function MessagesScreen() {
  const { width } = useWindowDimensions();
  const scale = Math.min(Math.max(width / 390, 0.88), 1.15);
  const styles = createStyles(scale);
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [searchResults, setSearchResults] = useState<UserSearchResult[]>([]);
  const [searchQuery, setSearchQuery] = useState("");
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [currentUserId, setCurrentUserId] = useState<string | null>(null);
  const searchRequestId = useRef(0);
  const contactsRequestId = useRef(0);
  const contactsRef = useRef(contacts);

  useEffect(() => {
    contactsRef.current = contacts;
  }, [contacts]);

  const loadContacts = useCallback(async () => {
    const requestId = ++contactsRequestId.current;
    setIsLoading(true);
    setLoadError(null);

    try {
      const supabase = getSupabaseClient();
      const {
        data: { user },
        error: userError,
      } = await supabase.auth.getUser();

      if (userError) throw userError;
      if (!user) throw new Error("Sign in to view contacts.");
      setCurrentUserId(user.id);

      const { data: conversations, error: conversationsError } = await supabase
        .from("message_conversations")
        .select("contact_id, last_message_at, last_message_text, last_sender_id, has_unread")
        .order("last_message_at", { ascending: false });

      if (conversationsError) throw conversationsError;

      if (!conversations?.length) {
        if (requestId === contactsRequestId.current) setContacts([]);
        return;
      }

      const { data: profiles, error: profilesError } = await supabase
        .from("users_table")
        .select("id, first_name, last_name, role, profile_image_url")
        .in("id", conversations.map((conversation: { contact_id: string }) => conversation.contact_id));

      if (profilesError) throw profilesError;

      const conversationsByContact = new Map(
        (conversations as ConversationSummary[]).map((conversation) => [
          conversation.contact_id,
          conversation,
        ])
      );
      if (requestId === contactsRequestId.current) {
        setContacts(
          ((profiles ?? []) as ConversationContact[])
            .map((profile) => {
              const conversation = conversationsByContact.get(profile.id);
              return {
                ...profile,
                last_message_at: conversation?.last_message_at ?? "",
                last_message_text: conversation?.last_message_text,
                last_sender_id: conversation?.last_sender_id,
                has_unread: conversation?.has_unread ?? false,
              };
            })
            .sort((left, right) =>
              (right.last_message_at ?? "").localeCompare(left.last_message_at ?? "")
            )
        );
      }
    } catch (error) {
      console.error("Failed to load message contacts:", error);
      if (requestId === contactsRequestId.current) {
        setLoadError(
          error instanceof Error ? error.message : "Could not load contacts. Please try again."
        );
      }
    } finally {
      if (requestId === contactsRequestId.current) setIsLoading(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      if (!searchQuery.trim()) void loadContacts();
    }, [loadContacts, searchQuery])
  );

  useEffect(() => {
    const query = searchQuery.trim();
    const requestId = ++searchRequestId.current;

    if (!query) {
      return;
    }
    contactsRequestId.current += 1;

    const timeout = setTimeout(() => {
      setIsLoading(true);
      setLoadError(null);
      void (async () => {
        try {
          const supabase = getSupabaseClient();
          const {
            data: { user },
            error: userError,
          } = await supabase.auth.getUser();

          if (userError) throw userError;
          if (!user) throw new Error("Sign in to search users.");

          const pattern = `%${query.replace(/[\\%_]/g, "\\$&")}%`;
          const [firstNameResults, lastNameResults] = await Promise.all([
            supabase
              .from("users_table")
              .select("id, first_name, last_name, role, profile_image_url")
              .neq("id", user.id)
              .ilike("first_name", pattern)
              .limit(50),
            supabase
              .from("users_table")
              .select("id, first_name, last_name, role, profile_image_url")
              .neq("id", user.id)
              .ilike("last_name", pattern)
              .limit(50),
          ]);

          if (firstNameResults.error) throw firstNameResults.error;
          if (lastNameResults.error) throw lastNameResults.error;
          if (requestId !== searchRequestId.current) return;

          const uniqueUsers = new Map<string, UserSearchResult>();
          for (const profile of [
            ...(firstNameResults.data ?? []),
            ...(lastNameResults.data ?? []),
          ] as UserSearchResult[]) {
            uniqueUsers.set(profile.id, profile);
          }

          setSearchResults(
            [...uniqueUsers.values()]
              .map((profile) => {
                const conversation = contactsRef.current.find((contact) => contact.id === profile.id);
                return {
                  ...profile,
                  last_message_at: conversation?.last_message_at ?? "",
                  last_message_text: conversation?.last_message_text,
                  last_sender_id: conversation?.last_sender_id,
                  has_unread: conversation?.has_unread ?? false,
                };
              })
              .sort((left, right) => getContactName(left).localeCompare(getContactName(right)))
          );
        } catch (error) {
          if (requestId !== searchRequestId.current) return;
          console.error("Failed to search message users:", error);
          setLoadError(
            error instanceof Error ? error.message : "Could not search users. Please try again."
          );
          setSearchResults([]);
        } finally {
          if (requestId === searchRequestId.current) setIsLoading(false);
        }
      })();
    }, 250);

    return () => clearTimeout(timeout);
  }, [loadContacts, searchQuery]);

  const visibleContacts = searchQuery.trim() ? searchResults : contacts;

  const renderContact = ({ item }: { item: UserSearchResult }) => (
    <TouchableOpacity
      style={styles.contactRow}
      activeOpacity={0.75}
      onPress={() => router.push({ pathname: "/chat/[userId]", params: { userId: item.id } } as never)}
      accessibilityRole="button"
      accessibilityLabel={`Open chat with ${getContactName(item)}`}
    >
      <View style={styles.unreadIndicatorSlot}>
        {item.has_unread && <View style={styles.unreadIndicator} />}
      </View>
      {item.profile_image_url ? (
        <Image
          source={{ uri: item.profile_image_url }}
          style={styles.avatar}
          resizeMode="cover"
          accessibilityLabel={`${getContactName(item)} profile photo`}
        />
      ) : (
        <View style={[styles.avatar, styles.avatarFallback]}>
          <Text style={styles.avatarInitials}>
            {`${item.first_name?.[0] ?? ""}${item.last_name?.[0] ?? ""}`.toUpperCase() || "?"}
          </Text>
        </View>
      )}
      <View style={styles.contactDetails}>
        <Text style={styles.contactName} numberOfLines={1}>{getContactName(item)}</Text>
        <Text
          style={[styles.contactPreview, item.has_unread && styles.unreadContactPreview]}
          numberOfLines={1}
        >
          {item.last_message_text
            ? `${item.last_sender_id === currentUserId ? "You: " : ""}${item.last_message_text}`
            : "Start a conversation"}
        </Text>
      </View>
    </TouchableOpacity>
  );

  return (
    <SafeAreaView style={styles.safeArea} edges={["top", "bottom"]}>
      <StatusBar barStyle="light-content" backgroundColor={NAVY} />
      <View style={styles.screen}>
        <View style={styles.topBar}>
          <Text style={styles.title}>Chats</Text>
          <TouchableOpacity
            style={styles.closeButton}
            onPress={() => router.back()}
            activeOpacity={0.75}
            accessibilityRole="button"
            accessibilityLabel="Close chats"
          >
            <X size={24 * scale} color={NAVY} strokeWidth={1.8} />
          </TouchableOpacity>
        </View>

        <View style={styles.searchBox}>
          <Search size={18 * scale} color={MUTED} />
          <TextInput
            value={searchQuery}
            onChangeText={setSearchQuery}
            placeholder="Search"
            placeholderTextColor={MUTED}
            style={styles.searchInput}
            autoCapitalize="none"
            autoCorrect={false}
            accessibilityLabel="Search contacts"
            returnKeyType="search"
          />
        </View>

        {isLoading ? (
          <View style={styles.stateContainer}>
            <ActivityIndicator color={TEXT} />
          </View>
        ) : loadError ? (
          <View style={styles.stateContainer}>
            <Text style={styles.stateText}>{loadError}</Text>
            <TouchableOpacity onPress={() => void loadContacts()} activeOpacity={0.75}>
              <Text style={styles.retryText}>Try again</Text>
            </TouchableOpacity>
          </View>
        ) : visibleContacts.length === 0 ? (
          <View style={styles.stateContainer}>
            <Text style={styles.stateText}>
              {searchQuery.trim() ? "No users match your search." : "No conversations yet."}
            </Text>
          </View>
        ) : (
          <FlatList
            data={visibleContacts}
            renderItem={renderContact}
            keyExtractor={(item) => item.id}
            contentContainerStyle={styles.contactList}
            keyboardShouldPersistTaps="handled"
          />
        )}
      </View>
    </SafeAreaView>
  );
}

function createStyles(scale: number) {
  const horizontalInset = Math.round(42 * scale);
  const avatarSize = Math.round(60 * scale);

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
      minHeight: Math.round(62 * scale),
      paddingHorizontal: Math.round(16 * scale),
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
    },
    title: {
      color: TEXT,
      fontSize: 20 * scale,
      fontWeight: "600",
    },
    closeButton: {
      width: Math.round(50 * scale),
      height: Math.round(50 * scale),
      borderRadius: Math.round(25 * scale),
      backgroundColor: "#FFFFFF",
      alignItems: "center",
      justifyContent: "center",
    },
    searchBox: {
      height: Math.round(36 * scale),
      marginHorizontal: horizontalInset,
      marginTop: Math.round(16 * scale),
      marginBottom: Math.round(22 * scale),
      paddingHorizontal: Math.round(12 * scale),
      borderRadius: Math.round(11 * scale),
      backgroundColor: SEARCH_BG,
      flexDirection: "row",
      alignItems: "center",
      gap: Math.round(8 * scale),
    },
    searchInput: {
      flex: 1,
      padding: 0,
      color: TEXT,
      fontSize: 13 * scale,
    },
    contactList: {
      paddingHorizontal: horizontalInset,
      paddingBottom: Math.round(24 * scale),
    },
    contactRow: {
      minHeight: avatarSize,
      flexDirection: "row",
      alignItems: "center",
      marginBottom: Math.round(28 * scale),
    },
    avatar: {
      width: avatarSize,
      height: avatarSize,
      borderRadius: Math.round(7 * scale),
      backgroundColor: SEARCH_BG,
    },
    avatarFallback: {
      alignItems: "center",
      justifyContent: "center",
    },
    avatarInitials: {
      color: TEXT,
      fontSize: 18 * scale,
      fontWeight: "600",
    },
    unreadIndicatorSlot: {
      width: Math.round(12 * scale),
      height: Math.round(12 * scale),
      marginRight: Math.round(6 * scale),
      alignItems: "center",
      justifyContent: "center",
    },
    unreadIndicator: {
      width: Math.round(8 * scale),
      height: Math.round(8 * scale),
      borderRadius: Math.round(4 * scale),
      backgroundColor: "#E87B3E",
    },
    contactDetails: {
      flex: 1,
      marginLeft: Math.round(12 * scale),
      gap: Math.round(5 * scale),
    },
    contactName: {
      color: "#D8DBE3",
      fontSize: 16 * scale,
      fontWeight: "500",
    },
    contactPreview: {
      color: MUTED,
      fontSize: 14 * scale,
    },
    unreadContactPreview: {
      color: "#D8DBE3",
      fontWeight: "600",
    },
    stateContainer: {
      flex: 1,
      paddingHorizontal: horizontalInset,
      alignItems: "center",
      justifyContent: "center",
      gap: Math.round(12 * scale),
    },
    stateText: {
      color: MUTED,
      fontSize: 14 * scale,
      textAlign: "center",
    },
    retryText: {
      color: TEXT,
      fontSize: 14 * scale,
      fontWeight: "600",
    },
  });
}
