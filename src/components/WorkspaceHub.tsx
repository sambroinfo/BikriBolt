import { useCallback, useEffect, useState } from 'react';
import { User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  onSnapshot,
  query,
  serverTimestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  db,
  handleFirestoreError,
  OperationType,
  projectId,
} from '../lib/firebase';
import {
  OrderStatus,
  PAYMENT_METHOD_LABELS,
  PaymentMethodId,
  PaymentStatus,
  StoreOrder,
} from '../types/store';

type WorkspaceTab =
  | 'drive'
  | 'gmail'
  | 'calendar'
  | 'tasks'
  | 'meet'
  | 'chat'
  | 'forms';

interface SavedPreorder {
  id: string;
  modelName: string;
  finish: string;
  specLabel: string;
  qty: number;
  totalAmount: number;
  status: 'reserved' | 'cancelled';
  createdAt?: { seconds: number } | null;
}

interface PendingConfirm {
  title: string;
  description: string;
  confirmLabel: string;
  danger?: boolean;
  onConfirm: () => Promise<void>;
}

interface WorkspaceHubProps {
  user: User | null;
  accessToken: string | null;
  authReady: boolean;
  isLoggingIn: boolean;
  activeModelName: string;
  activeFinishLabel: string;
  activeStorageLabel: string;
  activePrice: number;
  currencySymbol: string;
  hasAdminAccess: boolean;
  activeRoleLabel: string;
  pendingInviteCount: number;
  onOpenAdmin: () => void;
  onSignIn: () => Promise<void>;
  onSignOut: () => Promise<void>;
}

interface DriveFileItem {
  id: string;
  name: string;
  mimeType: string;
  webViewLink?: string;
}

interface CalendarEventItem {
  id: string;
  summary?: string;
  start?: { dateTime?: string; date?: string };
  htmlLink?: string;
}

interface TaskItem {
  id: string;
  title: string;
  status: 'needsAction' | 'completed';
  due?: string;
}

interface MeetSpaceResult {
  name?: string;
  meetingUri?: string;
  meetingCode?: string;
}

interface ChatSpaceItem {
  name: string;
  displayName?: string;
  spaceType?: string;
}

interface ChatMessageItem {
  name: string;
  text?: string;
  createTime?: string;
}

interface FormSummary {
  title: string;
  description?: string;
  questionCount: number;
  responseCount: number;
}

interface GmailMessageItem {
  id: string;
  subject: string;
  from: string;
  date: string;
  snippet: string;
}

function encodeBase64UrlUtf8(input: string): string {
  const bytes = new TextEncoder().encode(input);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary)
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

function sanitizeHeaderValue(value: string): string {
  return value.replace(/[\r\n]+/g, ' ').trim();
}

export function WorkspaceHub({
  user,
  accessToken,
  authReady,
  isLoggingIn,
  activeModelName,
  activeFinishLabel,
  activeStorageLabel,
  activePrice,
  currencySymbol,
  hasAdminAccess,
  activeRoleLabel,
  pendingInviteCount,
  onOpenAdmin,
  onSignIn,
  onSignOut,
}: WorkspaceHubProps) {
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('drive');
  const [orderListMode, setOrderListMode] = useState<'orders' | 'preorders'>(
    'orders'
  );
  const [orders, setOrders] = useState<StoreOrder[]>([]);
  const [preorders, setPreorders] = useState<SavedPreorder[]>([]);
  const [ordersLoading, setOrdersLoading] = useState(false);
  const [ordersError, setOrdersError] = useState<string | null>(null);

  const [pendingConfirm, setPendingConfirm] = useState<PendingConfirm | null>(
    null
  );
  const [confirmBusy, setConfirmBusy] = useState(false);

  const [apiBusy, setApiBusy] = useState(false);
  const [apiError, setApiError] = useState<string | null>(null);
  const [apiNotice, setApiNotice] = useState<string | null>(null);

  // Drive state
  const [driveFiles, setDriveFiles] = useState<DriveFileItem[]>([]);

  // Calendar state
  const [calendarEvents, setCalendarEvents] = useState<CalendarEventItem[]>([]);
  const [eventTitle, setEventTitle] = useState(
    'SAMGROVE Hardware Review & Briefing'
  );

  // Tasks state
  const [taskListId, setTaskListId] = useState<string>('@default');
  const [tasks, setTasks] = useState<TaskItem[]>([]);
  const [newTaskTitle, setNewTaskTitle] = useState(
    'Confirm SAMGROVE Pro 14 configuration'
  );

  // Meet state
  const [meetSpace, setMeetSpace] = useState<MeetSpaceResult | null>(null);

  // Chat state
  const [chatSpaces, setChatSpaces] = useState<ChatSpaceItem[]>([]);
  const [selectedSpace, setSelectedSpace] = useState<string>('');
  const [chatMessages, setChatMessages] = useState<ChatMessageItem[]>([]);
  const [chatInput, setChatInput] = useState('');
  const [chatSetupRequired, setChatSetupRequired] = useState(false);

  // Forms state
  const [formIdInput, setFormIdInput] = useState('');
  const [formSummary, setFormSummary] = useState<FormSummary | null>(null);

  // Gmail state
  const [gmailMessages, setGmailMessages] = useState<GmailMessageItem[]>([]);
  const [gmailTo, setGmailTo] = useState('');
  const [gmailSubject, setGmailSubject] = useState(
    `SAMGROVE Spec Inquiry — ${activeModelName}`
  );
  const [gmailBody, setGmailBody] = useState('');

  // Subscribe to user's Firestore orders and pre-orders once auth is ready
  useEffect(() => {
    if (!authReady || !user) {
      setPreorders([]);
      setOrders([]);
      return;
    }

    setOrdersLoading(true);
    setOrdersError(null);
    const path = 'preorders';
    const q = query(collection(db, path), where('uid', '==', user.uid));

    const unsubPreorders = onSnapshot(
      q,
      (snapshot) => {
        const list: SavedPreorder[] = snapshot.docs.map((d) => {
          const data = d.data();
          return {
            id: d.id,
            modelName: String(data.modelName ?? ''),
            finish: String(data.finish ?? ''),
            specLabel: String(data.specLabel ?? ''),
            qty: Number(data.qty ?? 1),
            totalAmount: Number(data.totalAmount ?? 0),
            status: data.status === 'cancelled' ? 'cancelled' : 'reserved',
            createdAt: data.createdAt ?? null,
          };
        });
        list.sort(
          (a, b) => (b.createdAt?.seconds ?? 0) - (a.createdAt?.seconds ?? 0)
        );
        setPreorders(list);
        setOrdersLoading(false);
      },
      (error) => {
        setOrdersLoading(false);
        setOrdersError('Unable to load saved reservations from Firestore.');
        try {
          handleFirestoreError(error, OperationType.LIST, path);
        } catch {
          // Structured error logged inside handleFirestoreError
        }
      }
    );

    const ordersPath = 'orders';
    const oq = query(collection(db, ordersPath), where('uid', '==', user.uid));
    const unsubOrders = onSnapshot(
      oq,
      (snapshot) => {
        const list: StoreOrder[] = snapshot.docs.map((d) => {
          const data = d.data();
          return {
            id: d.id,
            uid: String(data.uid ?? ''),
            orderNumber: String(data.orderNumber ?? d.id),
            customerName: String(data.customerName ?? ''),
            customerEmail: String(data.customerEmail ?? ''),
            customerPhone: String(data.customerPhone ?? ''),
            shippingAddress: String(data.shippingAddress ?? ''),
            city: String(data.city ?? ''),
            postalCode: String(data.postalCode ?? ''),
            items: Array.isArray(data.items) ? data.items : [],
            subtotal: Number(data.subtotal ?? 0),
            shippingFee: Number(data.shippingFee ?? 0),
            totalAmount: Number(data.totalAmount ?? 0),
            paymentMethod:
              (data.paymentMethod as PaymentMethodId) || 'card_gateway',
            paymentDetails: data.paymentDetails || {},
            paymentStatus: (data.paymentStatus as PaymentStatus) || 'pending',
            orderStatus: (data.orderStatus as OrderStatus) || 'pending',
            createdAt: data.createdAt ?? null,
            updatedAt: data.updatedAt ?? null,
          };
        });
        list.sort(
          (a, b) => (b.createdAt?.seconds ?? 0) - (a.createdAt?.seconds ?? 0)
        );
        setOrders(list);
      },
      (error) => {
        try {
          handleFirestoreError(error, OperationType.LIST, ordersPath);
        } catch {
          // Logged structurally
        }
      }
    );

    return () => {
      unsubPreorders();
      unsubOrders();
    };
  }, [authReady, user]);

  const runWithToken = useCallback(
    async (fn: (token: string) => Promise<void>) => {
      if (!accessToken) {
        setApiError(
          'Your Google Workspace session needs authorization. Sign in with Google to continue.'
        );
        return;
      }
      setApiBusy(true);
      setApiError(null);
      setApiNotice(null);
      try {
        await fn(accessToken);
      } catch (err) {
        setApiError(
          err instanceof Error ? err.message : 'Workspace request failed.'
        );
      } finally {
        setApiBusy(false);
      }
    },
    [accessToken]
  );

  // Drive handlers
  const loadDriveFiles = useCallback(async () => {
    await runWithToken(async (token) => {
      const res = await fetch(
        'https://www.googleapis.com/drive/v3/files?pageSize=8&fields=files(id,name,mimeType,webViewLink)',
        { headers: { Authorization: `Bearer ${token}` } }
      );
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error?.message || 'Failed to list Drive files.');
      }
      setDriveFiles(data.files ?? []);
    });
  }, [runWithToken]);

  const exportSpecToDrive = () => {
    setPendingConfirm({
      title: 'Save Specification Sheet to Google Drive?',
      description: `This will create a new specification document for ${activeModelName} (${activeFinishLabel}, ${activeStorageLabel}) in your Google Drive.`,
      confirmLabel: 'Save to Drive',
      onConfirm: async () => {
        await runWithToken(async (token) => {
          const content = [
            `SAMGROVE HARDWARE SPECIFICATION`,
            `Model: ${activeModelName}`,
            `Finish: ${activeFinishLabel}`,
            `Storage: ${activeStorageLabel}`,
            `Price: $${activePrice.toLocaleString()}`,
            `Generated: ${new Date().toISOString()}`,
          ].join('\n');

          const metadata = {
            name: `${activeModelName.replace(/\s+/g, '_')}_Spec.txt`,
            mimeType: 'text/plain',
          };

          const boundary = 'samgrove_boundary_2026';
          const body =
            `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n` +
            JSON.stringify(metadata) +
            `\r\n--${boundary}\r\nContent-Type: text/plain\r\n\r\n` +
            content +
            `\r\n--${boundary}--`;

          const res = await fetch(
            'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,mimeType,webViewLink',
            {
              method: 'POST',
              headers: {
                Authorization: `Bearer ${token}`,
                'Content-Type': `multipart/related; boundary=${boundary}`,
              },
              body,
            }
          );
          const data = await res.json();
          if (!res.ok) {
            throw new Error(data.error?.message || 'Drive upload failed.');
          }
          setApiNotice(`Saved "${data.name}" to your Google Drive.`);
          await loadDriveFiles();
        });
      },
    });
  };

  // Calendar handlers
  const loadCalendarEvents = useCallback(async () => {
    await runWithToken(async (token) => {
      const nowIso = encodeURIComponent(new Date().toISOString());
      const res = await fetch(
        `https://www.googleapis.com/calendar/v3/calendars/primary/events?maxResults=6&singleEvents=true&orderBy=startTime&timeMin=${nowIso}`,
        { headers: { Authorization: `Bearer ${token}` } }
      );
      const data = await res.json();
      if (!res.ok) {
        throw new Error(
          data.error?.message || 'Failed to load Calendar events.'
        );
      }
      setCalendarEvents(data.items ?? []);
    });
  }, [runWithToken]);

  const scheduleBriefingEvent = () => {
    const summary = eventTitle.trim() || 'SAMGROVE Hardware Review';
    setPendingConfirm({
      title: 'Create Google Calendar Event?',
      description: `Add "${summary}" to your primary Google Calendar starting tomorrow at 10:00 AM (30 minutes).`,
      confirmLabel: 'Create Event',
      onConfirm: async () => {
        await runWithToken(async (token) => {
          const start = new Date();
          start.setDate(start.getDate() + 1);
          start.setHours(10, 0, 0, 0);
          const end = new Date(start.getTime() + 30 * 60 * 1000);

          const res = await fetch(
            'https://www.googleapis.com/calendar/v3/calendars/primary/events',
            {
              method: 'POST',
              headers: {
                Authorization: `Bearer ${token}`,
                'Content-Type': 'application/json',
              },
              body: JSON.stringify({
                summary,
                description: `Configuration: ${activeModelName} · ${activeFinishLabel} · ${activeStorageLabel}`,
                start: { dateTime: start.toISOString() },
                end: { dateTime: end.toISOString() },
              }),
            }
          );
          const data = await res.json();
          if (!res.ok) {
            throw new Error(
              data.error?.message || 'Failed to create Calendar event.'
            );
          }
          setApiNotice(`Scheduled "${data.summary}" on Google Calendar.`);
          await loadCalendarEvents();
        });
      },
    });
  };

  // Tasks handlers
  const loadTasks = useCallback(async () => {
    await runWithToken(async (token) => {
      const listsRes = await fetch(
        'https://tasks.googleapis.com/tasks/v1/users/@me/lists',
        { headers: { Authorization: `Bearer ${token}` } }
      );
      const listsData = await listsRes.json();
      if (!listsRes.ok) {
        throw new Error(
          listsData.error?.message || 'Failed to fetch Google Task lists.'
        );
      }
      const firstId = listsData.items?.[0]?.id ?? '@default';
      setTaskListId(firstId);

      const tasksRes = await fetch(
        `https://tasks.googleapis.com/tasks/v1/lists/${encodeURIComponent(firstId)}/tasks?maxResults=10&showCompleted=true`,
        { headers: { Authorization: `Bearer ${token}` } }
      );
      const tasksData = await tasksRes.json();
      if (!tasksRes.ok) {
        throw new Error(
          tasksData.error?.message || 'Failed to fetch Google Tasks.'
        );
      }
      setTasks(tasksData.items ?? []);
    });
  }, [runWithToken]);

  const addTask = () => {
    const title = newTaskTitle.trim();
    if (!title) return;
    setPendingConfirm({
      title: 'Add Task to Google Tasks?',
      description: `Create a new task titled "${title}" in your Google Tasks list.`,
      confirmLabel: 'Create Task',
      onConfirm: async () => {
        await runWithToken(async (token) => {
          const res = await fetch(
            `https://tasks.googleapis.com/tasks/v1/lists/${encodeURIComponent(taskListId)}/tasks`,
            {
              method: 'POST',
              headers: {
                Authorization: `Bearer ${token}`,
                'Content-Type': 'application/json',
              },
              body: JSON.stringify({ title }),
            }
          );
          const data = await res.json();
          if (!res.ok) {
            throw new Error(data.error?.message || 'Failed to create task.');
          }
          setApiNotice(`Added task "${data.title}".`);
          await loadTasks();
        });
      },
    });
  };

  const toggleTask = (task: TaskItem) => {
    const nextStatus =
      task.status === 'completed' ? 'needsAction' : 'completed';
    setPendingConfirm({
      title:
        nextStatus === 'completed'
          ? 'Mark Task Completed?'
          : 'Reopen Completed Task?',
      description: `Update "${task.title}" status in Google Tasks.`,
      confirmLabel: 'Update Task',
      onConfirm: async () => {
        await runWithToken(async (token) => {
          const res = await fetch(
            `https://tasks.googleapis.com/tasks/v1/lists/${encodeURIComponent(taskListId)}/tasks/${encodeURIComponent(task.id)}`,
            {
              method: 'PATCH',
              headers: {
                Authorization: `Bearer ${token}`,
                'Content-Type': 'application/json',
              },
              body: JSON.stringify({ status: nextStatus }),
            }
          );
          const data = await res.json();
          if (!res.ok) {
            throw new Error(data.error?.message || 'Failed to update task.');
          }
          await loadTasks();
        });
      },
    });
  };

  const deleteTask = (task: TaskItem) => {
    setPendingConfirm({
      title: 'Delete Google Task?',
      description: `Permanently delete "${task.title}" from your Google Tasks list?`,
      confirmLabel: 'Delete Task',
      danger: true,
      onConfirm: async () => {
        await runWithToken(async (token) => {
          const res = await fetch(
            `https://tasks.googleapis.com/tasks/v1/lists/${encodeURIComponent(taskListId)}/tasks/${encodeURIComponent(task.id)}`,
            {
              method: 'DELETE',
              headers: { Authorization: `Bearer ${token}` },
            }
          );
          if (!res.ok) {
            const data = await res.json().catch(() => ({}));
            throw new Error(data.error?.message || 'Failed to delete task.');
          }
          setApiNotice(`Deleted task "${task.title}".`);
          await loadTasks();
        });
      },
    });
  };

  // Meet handler
  const createMeetSpace = () => {
    setPendingConfirm({
      title: 'Create New Google Meet Space?',
      description:
        'Generate a new live Google Meet room link for your SAMGROVE hardware consultation.',
      confirmLabel: 'Create Meet Room',
      onConfirm: async () => {
        await runWithToken(async (token) => {
          const res = await fetch('https://meet.googleapis.com/v2/spaces', {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${token}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({}),
          });
          const data = await res.json();
          if (!res.ok) {
            throw new Error(
              data.error?.message || 'Failed to create Google Meet space.'
            );
          }
          setMeetSpace(data);
          setApiNotice('Google Meet space created.');
        });
      },
    });
  };

  // Chat handlers
  const loadChatSpaces = useCallback(async () => {
    await runWithToken(async (token) => {
      setChatSetupRequired(false);
      const res = await fetch('https://chat.googleapis.com/v1/spaces', {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      if (!res.ok) {
        const msg = String(data.error?.message || '');
        if (res.status === 404 || msg.includes('Chat app not found')) {
          setChatSetupRequired(true);
        }
        throw new Error(
          msg || 'Failed to load Google Chat spaces.'
        );
      }
      const spaces: ChatSpaceItem[] = data.spaces ?? [];
      setChatSpaces(spaces);
      if (spaces.length > 0 && !selectedSpace) {
        setSelectedSpace(spaces[0].name);
      }
    });
  }, [runWithToken, selectedSpace]);

  const loadChatMessages = async (spaceName: string) => {
    await runWithToken(async (token) => {
      const res = await fetch(
        `https://chat.googleapis.com/v1/${spaceName}/messages?pageSize=10`,
        { headers: { Authorization: `Bearer ${token}` } }
      );
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error?.message || 'Failed to load messages.');
      }
      setChatMessages(data.messages ?? []);
    });
  };

  const sendChatMessage = () => {
    const text = chatInput.trim();
    if (!text || !selectedSpace) return;
    setPendingConfirm({
      title: 'Send Google Chat Message?',
      description: `Post "${text}" to ${selectedSpace} on your behalf?`,
      confirmLabel: 'Send Message',
      onConfirm: async () => {
        await runWithToken(async (token) => {
          const res = await fetch(
            `https://chat.googleapis.com/v1/${selectedSpace}/messages`,
            {
              method: 'POST',
              headers: {
                Authorization: `Bearer ${token}`,
                'Content-Type': 'application/json',
              },
              body: JSON.stringify({ text }),
            }
          );
          const data = await res.json();
          if (!res.ok) {
            throw new Error(data.error?.message || 'Failed to send message.');
          }
          setChatInput('');
          setApiNotice('Message posted to Google Chat.');
          await loadChatMessages(selectedSpace);
        });
      },
    });
  };

  // Forms handler
  const loadFormDetails = async () => {
    const trimmed = formIdInput.trim();
    if (!trimmed) {
      setApiError('Enter a Google Form ID from the form URL.');
      return;
    }
    const safeFormId = encodeURIComponent(trimmed);
    await runWithToken(async (token) => {
      const formRes = await fetch(
        `https://forms.googleapis.com/v1/forms/${safeFormId}`,
        { headers: { Authorization: `Bearer ${token}` } }
      );
      const formData = await formRes.json();
      if (!formRes.ok) {
        throw new Error(
          formData.error?.message || 'Unable to load Google Form.'
        );
      }
      const respRes = await fetch(
        `https://forms.googleapis.com/v1/forms/${safeFormId}/responses`,
        { headers: { Authorization: `Bearer ${token}` } }
      );
      const respData = await respRes.json();
      setFormSummary({
        title: formData.info?.title || 'Untitled Form',
        description: formData.info?.description,
        questionCount: Array.isArray(formData.items) ? formData.items.length : 0,
        responseCount: Array.isArray(respData.responses)
          ? respData.responses.length
          : 0,
      });
    });
  };

  // Gmail handlers
  const loadGmailMessages = useCallback(async () => {
    await runWithToken(async (token) => {
      const listRes = await fetch(
        'https://gmail.googleapis.com/gmail/v1/users/me/messages?maxResults=6',
        { headers: { Authorization: `Bearer ${token}` } }
      );
      const listData = await listRes.json();
      if (!listRes.ok) {
        throw new Error(
          listData.error?.message || 'Failed to load Gmail messages.'
        );
      }

      const refs: { id: string }[] = listData.messages ?? [];
      if (refs.length === 0) {
        setGmailMessages([]);
        return;
      }

      const details = await Promise.all(
        refs.map(async (ref) => {
          const detailRes = await fetch(
            `https://gmail.googleapis.com/gmail/v1/users/me/messages/${encodeURIComponent(ref.id)}?format=metadata&metadataHeaders=Subject&metadataHeaders=From&metadataHeaders=Date`,
            { headers: { Authorization: `Bearer ${token}` } }
          );
          const detailData = await detailRes.json();
          if (!detailRes.ok) {
            throw new Error(
              detailData.error?.message || 'Failed to fetch message metadata.'
            );
          }
          const headers: { name?: string; value?: string }[] =
            detailData.payload?.headers ?? [];
          const findHeader = (name: string) =>
            headers.find(
              (h) => h.name?.toLowerCase() === name.toLowerCase()
            )?.value || '';
          return {
            id: String(detailData.id || ref.id),
            subject: findHeader('Subject') || '(No Subject)',
            from: findHeader('From') || 'Unknown sender',
            date: findHeader('Date') || '',
            snippet: String(detailData.snippet || ''),
          };
        })
      );

      setGmailMessages(details);
    });
  }, [runWithToken]);

  const sendGmailMessage = () => {
    const cleanTo = sanitizeHeaderValue(gmailTo);
    const cleanSubject =
      sanitizeHeaderValue(gmailSubject) || `SAMGROVE ${activeModelName}`;
    const bodyText =
      gmailBody.trim() ||
      `SAMGROVE Hardware Summary:\nModel: ${activeModelName}\nFinish: ${activeFinishLabel}\nStorage: ${activeStorageLabel}\nConfigured Price: $${activePrice.toLocaleString()}`;

    if (!cleanTo || !cleanTo.includes('@')) {
      setApiError('Enter a valid recipient email address.');
      return;
    }

    setPendingConfirm({
      title: 'Send Email via Gmail?',
      description: `Send "${cleanSubject}" to ${cleanTo} from your Gmail account?`,
      confirmLabel: 'Send Email',
      onConfirm: async () => {
        await runWithToken(async (token) => {
          const rawMime = [
            `To: ${cleanTo}`,
            `Subject: ${cleanSubject}`,
            'Content-Type: text/plain; charset=UTF-8',
            'MIME-Version: 1.0',
            '',
            bodyText,
          ].join('\r\n');

          const res = await fetch(
            'https://gmail.googleapis.com/gmail/v1/users/me/messages/send',
            {
              method: 'POST',
              headers: {
                Authorization: `Bearer ${token}`,
                'Content-Type': 'application/json',
              },
              body: JSON.stringify({
                raw: encodeBase64UrlUtf8(rawMime),
              }),
            }
          );
          const data = await res.json();
          if (!res.ok) {
            throw new Error(
              data.error?.message || 'Failed to send Gmail message.'
            );
          }
          setGmailBody('');
          setApiNotice(`Email sent to ${cleanTo}.`);
          await loadGmailMessages();
        });
      },
    });
  };

  const trashGmailMessage = (msg: GmailMessageItem) => {
    setPendingConfirm({
      title: 'Move Email to Trash?',
      description: `Move "${msg.subject}" from ${msg.from} to your Gmail Trash?`,
      confirmLabel: 'Move to Trash',
      danger: true,
      onConfirm: async () => {
        await runWithToken(async (token) => {
          const res = await fetch(
            `https://gmail.googleapis.com/gmail/v1/users/me/messages/${encodeURIComponent(msg.id)}/trash`,
            {
              method: 'POST',
              headers: { Authorization: `Bearer ${token}` },
            }
          );
          const data = await res.json();
          if (!res.ok) {
            throw new Error(
              data.error?.message || 'Failed to move message to Trash.'
            );
          }
          setApiNotice(`Moved "${msg.subject}" to Trash.`);
          setGmailMessages((prev) => prev.filter((item) => item.id !== msg.id));
        });
      },
    });
  };

  const cancelEcommerceOrder = (order: StoreOrder) => {
    setPendingConfirm({
      title: `Cancel Order ${order.orderNumber}?`,
      description: `Cancel this pending order (${currencySymbol}${order.totalAmount.toLocaleString()})?`,
      confirmLabel: 'Cancel Order',
      danger: true,
      onConfirm: async () => {
        const path = `orders/${order.id}`;
        try {
          await updateDoc(doc(db, 'orders', order.id), {
            orderStatus: 'cancelled',
            updatedAt: serverTimestamp(),
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.UPDATE, path);
        }
      },
    });
  };

  // Firestore Pre-Order actions (with user confirmation)
  const cancelSavedOrder = (order: SavedPreorder) => {
    setPendingConfirm({
      title: 'Cancel Saved Pre-Order?',
      description: `Mark your ${order.modelName} reservation ($${order.totalAmount.toLocaleString()}) as cancelled?`,
      confirmLabel: 'Cancel Pre-Order',
      danger: true,
      onConfirm: async () => {
        const path = `preorders/${order.id}`;
        try {
          await updateDoc(doc(db, 'preorders', order.id), {
            status: 'cancelled',
            updatedAt: serverTimestamp(),
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.UPDATE, path);
        }
      },
    });
  };

  const deleteSavedOrder = (order: SavedPreorder) => {
    setPendingConfirm({
      title: 'Delete Reservation Record?',
      description: `Remove your ${order.modelName} reservation record permanently from your account?`,
      confirmLabel: 'Delete Record',
      danger: true,
      onConfirm: async () => {
        const path = `preorders/${order.id}`;
        try {
          await deleteDoc(doc(db, 'preorders', order.id));
        } catch (err) {
          handleFirestoreError(err, OperationType.DELETE, path);
        }
      },
    });
  };

  const executeConfirm = async () => {
    if (!pendingConfirm) return;
    setConfirmBusy(true);
    try {
      await pendingConfirm.onConfirm();
      setPendingConfirm(null);
    } catch (err) {
      setApiError(err instanceof Error ? err.message : 'Operation failed.');
      setPendingConfirm(null);
    } finally {
      setConfirmBusy(false);
    }
  };

  return (
    <section id="workspace" className="workspace-section">
      <div className="container">
        <div className="workspace-header-row">
          <div>
            <span className="section-kicker">Connected Studio</span>
            <h2 className="section-title">Workspace &amp; Order Sync.</h2>
            <p className="section-sub">
              Sign in with Google to save SAMGROVE hardware pre-orders across
              sessions and connect Drive, Gmail, Calendar, Tasks, Meet, Chat,
              and Forms.
            </p>
          </div>

          {user ? (
            <div className="workspace-user-bar">
              <div className="workspace-user-meta">
                <span className="workspace-user-name">
                  {user.displayName || 'SAMGROVE Member'}
                </span>
                <span className="workspace-user-email">
                  {user.email} · {activeRoleLabel}
                </span>
              </div>
              {(hasAdminAccess || pendingInviteCount > 0) && (
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={onOpenAdmin}
                >
                  {pendingInviteCount > 0 && !hasAdminAccess
                    ? `Accept Role (${pendingInviteCount})`
                    : 'Admin Console'}
                </button>
              )}
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => void onSignOut()}
              >
                Sign out
              </button>
            </div>
          ) : (
            <button
              type="button"
              className="gsi-material-button"
              disabled={isLoggingIn}
              onClick={() => void onSignIn()}
            >
              <div className="gsi-material-button-state" />
              <div className="gsi-material-button-content-wrapper">
                <div className="gsi-material-button-icon">
                  <svg
                    version="1.1"
                    xmlns="http://www.w3.org/2000/svg"
                    viewBox="0 0 48 48"
                    style={{ display: 'block' }}
                  >
                    <path
                      fill="#EA4335"
                      d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
                    />
                    <path
                      fill="#4285F4"
                      d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
                    />
                    <path
                      fill="#FBBC05"
                      d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
                    />
                    <path
                      fill="#34A853"
                      d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
                    />
                    <path fill="none" d="M0 0h48v48H0z" />
                  </svg>
                </div>
                <span className="gsi-material-button-contents">
                  {isLoggingIn ? 'Signing in...' : 'Sign in with Google'}
                </span>
              </div>
            </button>
          )}
        </div>

        <div className="workspace-grid">
          {/* Left Column: E-Commerce Orders & Saved Pre-Orders (Firestore) */}
          <div className="workspace-card">
            <div className="workspace-card-head">
              <div className="workspace-mode-switch" role="tablist" aria-label="Order History">
                <button
                  type="button"
                  role="tab"
                  aria-selected={orderListMode === 'orders'}
                  className={`seg-btn${orderListMode === 'orders' ? ' is-active' : ''}`}
                  onClick={() => setOrderListMode('orders')}
                >
                  Orders ({orders.length})
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={orderListMode === 'preorders'}
                  className={`seg-btn${orderListMode === 'preorders' ? ' is-active' : ''}`}
                  onClick={() => setOrderListMode('preorders')}
                >
                  Pre-Orders ({preorders.length})
                </button>
              </div>
            </div>

            {!user ? (
              <p className="workspace-muted">
                Sign in with Google to view your SAMGROVE orders, gateway
                verification statuses, and saved reservations.
              </p>
            ) : orderListMode === 'orders' ? (
              orders.length === 0 ? (
                <p className="workspace-muted">
                  No completed checkout orders yet. Add hardware to your bag and
                  select Card, Bank Transfer, PayPal, bKash, Nagad, or COD.
                </p>
              ) : (
                <div className="workspace-list">
                  {orders.map((order) => (
                    <div key={order.id} className="saved-order-row">
                      <div>
                        <div className="saved-order-title">
                          {order.orderNumber} · {currencySymbol}
                          {order.totalAmount.toLocaleString()}
                        </div>
                        <div className="saved-order-meta">
                          {PAYMENT_METHOD_LABELS[order.paymentMethod]}
                          {order.paymentDetails.referenceId
                            ? ` · Ref: ${order.paymentDetails.referenceId}`
                            : ''}{' '}
                          · Pay: {order.paymentStatus} · Order: {order.orderStatus}
                        </div>
                      </div>
                      <div className="saved-order-actions">
                        {order.orderStatus === 'pending' && (
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm"
                            onClick={() => cancelEcommerceOrder(order)}
                          >
                            Cancel
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )
            ) : ordersLoading ? (
              <p className="workspace-muted">Loading reservations...</p>
            ) : ordersError ? (
              <p className="workspace-error-text">{ordersError}</p>
            ) : preorders.length === 0 ? (
              <p className="workspace-muted">
                No saved pre-orders yet.
              </p>
            ) : (
              <div className="workspace-list">
                {preorders.map((order) => (
                  <div key={order.id} className="saved-order-row">
                    <div>
                      <div className="saved-order-title">
                        {order.modelName} × {order.qty}
                      </div>
                      <div className="saved-order-meta">
                        {order.finish} · {order.specLabel} · $
                        {order.totalAmount.toLocaleString()} · {order.status}
                      </div>
                    </div>
                    <div className="saved-order-actions">
                      {order.status === 'reserved' && (
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          onClick={() => cancelSavedOrder(order)}
                        >
                          Cancel
                        </button>
                      )}
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        onClick={() => deleteSavedOrder(order)}
                      >
                        Remove
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Right Column: Google Workspace Tools */}
          <div className="workspace-card">
            <div className="workspace-tabs" role="tablist" aria-label="Workspace services">
              {(
                [
                  ['drive', 'Drive'],
                  ['gmail', 'Gmail'],
                  ['calendar', 'Calendar'],
                  ['tasks', 'Tasks'],
                  ['meet', 'Meet'],
                  ['chat', 'Chat'],
                  ['forms', 'Forms'],
                ] as [WorkspaceTab, string][]
              ).map(([tabKey, label]) => (
                <button
                  key={tabKey}
                  type="button"
                  role="tab"
                  aria-selected={activeTab === tabKey}
                  className={`seg-btn${activeTab === tabKey ? ' is-active' : ''}`}
                  onClick={() => {
                    setActiveTab(tabKey);
                    setApiError(null);
                    setApiNotice(null);
                  }}
                >
                  {label}
                </button>
              ))}
            </div>

            {!user || !accessToken ? (
              <div className="workspace-auth-prompt">
                <p className="workspace-muted">
                  {user
                    ? 'Reconnect Google to grant Workspace access for this session.'
                    : 'Sign in with Google to interact with Drive, Gmail, Calendar, Tasks, Meet, Chat, and Forms.'}
                </p>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  disabled={isLoggingIn}
                  onClick={() => void onSignIn()}
                >
                  {isLoggingIn ? 'Connecting...' : 'Authorize Google Workspace'}
                </button>
              </div>
            ) : (
              <div className="workspace-panel-body">
                {apiError && (
                  <div className="workspace-alert workspace-alert-error">
                    <p>{apiError}</p>
                    {chatSetupRequired && (
                      <p className="workspace-alert-sub">
                        Google Chat API requires a Business or Enterprise Google
                        Workspace account and Chat app configuration in{' '}
                        <a
                          href={`https://console.cloud.google.com/apis/api/chat.googleapis.com/hangouts-chat?project=${encodeURIComponent(projectId)}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="workspace-link"
                        >
                          Google Cloud Console
                        </a>
                        .
                      </p>
                    )}
                  </div>
                )}

                {apiNotice && (
                  <div className="workspace-alert workspace-alert-ok">
                    {apiNotice}
                  </div>
                )}

                {activeTab === 'drive' && (
                  <div className="workspace-tool">
                    <div className="workspace-tool-actions">
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        disabled={apiBusy}
                        onClick={() => void loadDriveFiles()}
                      >
                        {apiBusy ? 'Loading...' : 'List Drive Files'}
                      </button>
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        disabled={apiBusy}
                        onClick={exportSpecToDrive}
                      >
                        Save Spec Sheet to Drive
                      </button>
                    </div>
                    <div className="workspace-list">
                      {driveFiles.length === 0 ? (
                        <p className="workspace-muted">
                          Fetch recent Drive files or save your active SAMGROVE
                          configuration sheet.
                        </p>
                      ) : (
                        driveFiles.map((f) => (
                          <div key={f.id} className="workspace-item-row">
                            <span className="workspace-item-title">{f.name}</span>
                            {f.webViewLink && (
                              <a
                                href={f.webViewLink}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="workspace-link"
                              >
                                Open
                              </a>
                            )}
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                )}

                {activeTab === 'gmail' && (
                  <div className="workspace-tool">
                    <div className="workspace-tool-actions">
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        disabled={apiBusy}
                        onClick={() => void loadGmailMessages()}
                      >
                        {apiBusy ? 'Loading...' : 'Refresh Inbox'}
                      </button>
                    </div>
                    <div className="workspace-input-row">
                      <input
                        type="email"
                        className="workspace-input"
                        placeholder="Recipient email..."
                        value={gmailTo}
                        onChange={(e) => setGmailTo(e.target.value)}
                        aria-label="Recipient email address"
                      />
                      <input
                        type="text"
                        className="workspace-input"
                        placeholder="Subject..."
                        value={gmailSubject}
                        onChange={(e) => setGmailSubject(e.target.value)}
                        aria-label="Email subject"
                      />
                    </div>
                    <div className="workspace-input-row">
                      <input
                        type="text"
                        className="workspace-input"
                        placeholder={`Optional note (defaults to ${activeModelName} spec summary)...`}
                        value={gmailBody}
                        onChange={(e) => setGmailBody(e.target.value)}
                        aria-label="Email body"
                      />
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        disabled={apiBusy || !gmailTo.trim()}
                        onClick={sendGmailMessage}
                      >
                        Send Email
                      </button>
                    </div>
                    <div className="workspace-list">
                      {gmailMessages.length === 0 ? (
                        <p className="workspace-muted">
                          Click Refresh Inbox to view your recent Gmail messages
                          or compose a hardware spec note above.
                        </p>
                      ) : (
                        gmailMessages.map((msg) => (
                          <div key={msg.id} className="workspace-item-row">
                            <div>
                              <div className="workspace-item-title">
                                {msg.subject}
                              </div>
                              <div className="workspace-item-meta">
                                {msg.from}
                                {msg.snippet ? ` · ${msg.snippet.slice(0, 72)}` : ''}
                              </div>
                            </div>
                            <button
                              type="button"
                              className="btn btn-ghost btn-sm"
                              onClick={() => trashGmailMessage(msg)}
                            >
                              Trash
                            </button>
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                )}

                {activeTab === 'calendar' && (
                  <div className="workspace-tool">
                    <div className="workspace-input-row">
                      <input
                        type="text"
                        className="workspace-input"
                        value={eventTitle}
                        onChange={(e) => setEventTitle(e.target.value)}
                        aria-label="Calendar event title"
                      />
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        disabled={apiBusy}
                        onClick={scheduleBriefingEvent}
                      >
                        Schedule
                      </button>
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        disabled={apiBusy}
                        onClick={() => void loadCalendarEvents()}
                      >
                        Refresh
                      </button>
                    </div>
                    <div className="workspace-list">
                      {calendarEvents.length === 0 ? (
                        <p className="workspace-muted">
                          Click Refresh to load upcoming events from your
                          primary Google Calendar.
                        </p>
                      ) : (
                        calendarEvents.map((ev) => (
                          <div key={ev.id} className="workspace-item-row">
                            <div>
                              <div className="workspace-item-title">
                                {ev.summary || 'Untitled Event'}
                              </div>
                              <div className="workspace-item-meta">
                                {ev.start?.dateTime || ev.start?.date || ''}
                              </div>
                            </div>
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                )}

                {activeTab === 'tasks' && (
                  <div className="workspace-tool">
                    <div className="workspace-input-row">
                      <input
                        type="text"
                        className="workspace-input"
                        value={newTaskTitle}
                        onChange={(e) => setNewTaskTitle(e.target.value)}
                        aria-label="New Google Task title"
                      />
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        disabled={apiBusy}
                        onClick={addTask}
                      >
                        Add Task
                      </button>
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        disabled={apiBusy}
                        onClick={() => void loadTasks()}
                      >
                        Refresh
                      </button>
                    </div>
                    <div className="workspace-list">
                      {tasks.length === 0 ? (
                        <p className="workspace-muted">
                          Click Refresh to load tasks from Google Tasks.
                        </p>
                      ) : (
                        tasks.map((t) => (
                          <div key={t.id} className="workspace-item-row">
                            <span className="workspace-item-title">
                              {t.status === 'completed' ? '[Done] ' : ''}
                              {t.title}
                            </span>
                            <div className="saved-order-actions">
                              <button
                                type="button"
                                className="btn btn-ghost btn-sm"
                                onClick={() => toggleTask(t)}
                              >
                                {t.status === 'completed' ? 'Reopen' : 'Done'}
                              </button>
                              <button
                                type="button"
                                className="btn btn-ghost btn-sm"
                                onClick={() => deleteTask(t)}
                              >
                                Delete
                              </button>
                            </div>
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                )}

                {activeTab === 'meet' && (
                  <div className="workspace-tool">
                    <div className="workspace-tool-actions">
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        disabled={apiBusy}
                        onClick={createMeetSpace}
                      >
                        Create Google Meet Room
                      </button>
                    </div>
                    {meetSpace ? (
                      <div className="workspace-item-row">
                        <div>
                          <div className="workspace-item-title">
                            Meet Code: {meetSpace.meetingCode || 'Ready'}
                          </div>
                          <div className="workspace-item-meta">
                            {meetSpace.meetingUri}
                          </div>
                        </div>
                        {meetSpace.meetingUri && (
                          <a
                            href={meetSpace.meetingUri}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="btn btn-ghost btn-sm"
                          >
                            Join
                          </a>
                        )}
                      </div>
                    ) : (
                      <p className="workspace-muted">
                        Create an instant Google Meet video space for a hardware
                        walkthrough or team review.
                      </p>
                    )}
                  </div>
                )}

                {activeTab === 'chat' && (
                  <div className="workspace-tool">
                    <div className="workspace-tool-actions">
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        disabled={apiBusy}
                        onClick={() => void loadChatSpaces()}
                      >
                        Load Chat Spaces
                      </button>
                      {selectedSpace && (
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          disabled={apiBusy}
                          onClick={() => void loadChatMessages(selectedSpace)}
                        >
                          Load Messages
                        </button>
                      )}
                    </div>
                    {chatSpaces.length > 0 && (
                      <div className="workspace-input-row">
                        <input
                          type="text"
                          className="workspace-input"
                          placeholder="Post update to space..."
                          value={chatInput}
                          onChange={(e) => setChatInput(e.target.value)}
                          aria-label="Google Chat message"
                        />
                        <button
                          type="button"
                          className="btn btn-primary btn-sm"
                          disabled={apiBusy || !chatInput.trim()}
                          onClick={sendChatMessage}
                        >
                          Send
                        </button>
                      </div>
                    )}
                    <div className="workspace-list">
                      {chatMessages.length > 0 ? (
                        chatMessages.map((m) => (
                          <div key={m.name} className="workspace-item-row">
                            <span className="workspace-item-title">
                              {m.text || '(Attachment)'}
                            </span>
                          </div>
                        ))
                      ) : (
                        <p className="workspace-muted">
                          Requires a Business or Enterprise Google Workspace
                          account with the Google Chat app configured in Cloud
                          Console.
                        </p>
                      )}
                    </div>
                  </div>
                )}

                {activeTab === 'forms' && (
                  <div className="workspace-tool">
                    <div className="workspace-input-row">
                      <input
                        type="text"
                        className="workspace-input"
                        placeholder="Paste Google Form ID..."
                        value={formIdInput}
                        onChange={(e) => setFormIdInput(e.target.value)}
                        aria-label="Google Form ID"
                      />
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        disabled={apiBusy}
                        onClick={() => void loadFormDetails()}
                      >
                        Inspect Form
                      </button>
                    </div>
                    {formSummary ? (
                      <div className="workspace-item-row">
                        <div>
                          <div className="workspace-item-title">
                            {formSummary.title}
                          </div>
                          <div className="workspace-item-meta">
                            {formSummary.questionCount} items ·{' '}
                            {formSummary.responseCount} responses
                          </div>
                        </div>
                      </div>
                    ) : (
                      <p className="workspace-muted">
                        Enter a Google Form ID to inspect form structure and
                        response counts.
                      </p>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Explicit User Confirmation Modal for Destructive / Mutating Operations */}
      {pendingConfirm && (
        <>
          <div
            className="drawer-backdrop"
            onClick={() => !confirmBusy && setPendingConfirm(null)}
          />
          <div
            className="confirm-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="confirm-modal-title"
          >
            <h3 id="confirm-modal-title" className="confirm-modal-title">
              {pendingConfirm.title}
            </h3>
            <p className="confirm-modal-desc">{pendingConfirm.description}</p>
            <div className="confirm-modal-actions">
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                disabled={confirmBusy}
                onClick={() => setPendingConfirm(null)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                disabled={confirmBusy}
                onClick={() => void executeConfirm()}
              >
                {confirmBusy ? 'Applying...' : pendingConfirm.confirmLabel}
              </button>
            </div>
          </div>
        </>
      )}
    </section>
  );
}
