import { msg } from "gt-react-native";
import { Alert } from "react-native";

import { m } from "../../i18n/messages";
import type { ConfirmDialogRequest, TextInputDialogRequest } from "./Dialog.types";
import { setPromptOpen } from "./openPrompt";

export type { ConfirmDialogRequest, TextInputDialogRequest } from "./Dialog.types";

export function alert(...args: Parameters<typeof Alert.alert>): void {
  Alert.alert(...args);
}

export function confirm(request: ConfirmDialogRequest): void {
  Alert.alert(request.title, request.message, [
    { text: request.cancelText ?? m(msg("Cancel")), style: "cancel", onPress: request.onCancel },
    {
      text: request.confirmText,
      style: request.destructive ? "destructive" : "default",
      onPress: request.onConfirm,
    },
  ]);
}

export function prompt(request: TextInputDialogRequest): void {
  setPromptOpen(true);
  Alert.prompt(
    request.title,
    request.message,
    [
      {
        text: request.cancelText ?? m(msg("Cancel")),
        style: "cancel",
        onPress: () => {
          setPromptOpen(false);
          request.onCancel?.();
        },
      },
      {
        text: request.confirmText,
        onPress: (value) => {
          setPromptOpen(false);
          request.onConfirm(value ?? "");
        },
      },
    ],
    "plain-text",
    request.initialValue,
  );
}

export function Host() {
  return null;
}
