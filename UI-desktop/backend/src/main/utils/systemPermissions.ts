/**
 * Copyright (c) 2025 Bytedance, Inc. and its affiliates.
 * SPDX-License-Identifier: Apache-2.0
 */
import * as env from '@main/env';
import { logger } from '@main/logger';

let hasScreenRecordingPermission = false;
let hasAccessibilityPermission = false;

type ScreenCapturePermissionsModule =
  typeof import('@computer-use/mac-screen-capture-permissions');
type NodeMacPermissions = typeof import('@computer-use/node-mac-permissions');

const wrapWithWarning =
  (
    message: string,
    nativeFunction: (...args: unknown[]) => unknown,
  ) =>
  (...args: unknown[]) => {
    console.warn(message);
    return nativeFunction(...args);
  };

const loadMacPermissionModules = async (): Promise<{
  permissions: NodeMacPermissions;
  screenCapturePermissions: ScreenCapturePermissionsModule;
}> => {
  const [screenCapturePermissions, permissionsModule] = await Promise.all([
    import('@computer-use/mac-screen-capture-permissions'),
    import('@computer-use/node-mac-permissions'),
  ]);

  return {
    permissions: permissionsModule,
    screenCapturePermissions,
  };
};

const askForAccessibility = (
  permissions: NodeMacPermissions,
  nativeFunction: (...args: unknown[]) => unknown,
  functionName: string,
): ((...args: unknown[]) => unknown) | undefined => {
  const accessibilityStatus = permissions.getAuthStatus('accessibility');
  logger.info('[accessibilityStatus]', accessibilityStatus);

  if (accessibilityStatus === 'authorized') {
    hasAccessibilityPermission = true;
    return nativeFunction;
  } else if (
    accessibilityStatus === 'not determined' ||
    accessibilityStatus === 'denied'
  ) {
    hasAccessibilityPermission = false;
    permissions.askForAccessibilityAccess();
    return wrapWithWarning(
      `##### WARNING! The application running this script tries to access accessibility features to execute ${functionName}! Please grant requested access and visit https://github.com/nut-tree/nut.js#macos for further information. #####`,
      nativeFunction,
    );
  }

  return undefined;
};

const askForScreenRecording = (
  permissions: NodeMacPermissions,
  nativeFunction: (...args: unknown[]) => unknown,
  functionName: string,
): ((...args: unknown[]) => unknown) | undefined => {
  const screenCaptureStatus = permissions.getAuthStatus('screen');

  if (screenCaptureStatus === 'authorized') {
    hasScreenRecordingPermission = true;
    return nativeFunction;
  } else if (
    screenCaptureStatus === 'not determined' ||
    screenCaptureStatus === 'denied'
  ) {
    hasScreenRecordingPermission = false;
    permissions.askForScreenCaptureAccess();
    return wrapWithWarning(
      `##### WARNING! The application running this script tries to screen recording features to execute ${functionName}! Please grant the requested access for further information. #####`,
      nativeFunction,
    );
  }

  return undefined;
};

export const ensurePermissions = async (): Promise<{
  screenCapture: boolean;
  accessibility: boolean;
}> => {
  if (env.isE2eTest || process.platform !== 'darwin') {
    return {
      screenCapture: true,
      accessibility: true,
    };
  }

  const { permissions, screenCapturePermissions } =
    await loadMacPermissionModules();

  logger.info(
    'Has asked permissions?',
    screenCapturePermissions.hasPromptedForPermission(),
  );

  hasScreenRecordingPermission =
    screenCapturePermissions.hasScreenCapturePermission();
  logger.info('Has permissions?', hasScreenRecordingPermission);
  logger.info(
    'Has asked permissions?',
    screenCapturePermissions.hasPromptedForPermission(),
  );

  if (!hasScreenRecordingPermission) {
    screenCapturePermissions.openSystemPreferences();
  }

  askForAccessibility(permissions, () => {}, 'execute accessibility');
  askForScreenRecording(permissions, () => {}, 'execute screen recording');

  logger.info(
    '[ensurePermissions] hasScreenRecordingPermission',
    hasScreenRecordingPermission,
    'hasAccessibilityPermission',
    hasAccessibilityPermission,
  );

  return {
    screenCapture: hasScreenRecordingPermission,
    accessibility: hasAccessibilityPermission,
  };
};
