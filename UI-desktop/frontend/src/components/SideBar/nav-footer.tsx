/**
 * Copyright (c) 2025 Bytedance, Inc. and its affiliates.
 * SPDX-License-Identifier: Apache-2.0
 */
import { PanelLeft, Settings } from 'lucide-react';

import {
  SidebarGroup,
  SidebarMenu,
  SidebarMenuButton,
  useSidebar,
} from '@renderer/components/ui/sidebar';

interface NavSettingsProps {
  onClick: () => void;
}

export function NavSettings({ onClick }: NavSettingsProps) {
  const { toggleSidebar } = useSidebar();

  return (
    <SidebarGroup>
      <SidebarMenu className="items-center gap-1">
        <SidebarMenuButton
          className="font-medium"
          onClick={toggleSidebar}
          tooltip="切换侧边栏"
        >
          <PanelLeft />
          <span>切换侧边栏</span>
        </SidebarMenuButton>
        <SidebarMenuButton className="font-medium" onClick={onClick}>
          <Settings />
          <span>设置</span>
        </SidebarMenuButton>
      </SidebarMenu>
    </SidebarGroup>
  );
}
