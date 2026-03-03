/**
 * Copyright (c) 2025 Bytedance, Inc. and its affiliates.
 * SPDX-License-Identifier: Apache-2.0
 */
import { useState } from 'react';
import { useNavigate } from 'react-router';

import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@renderer/components/ui/card';
import { Button } from '@renderer/components/ui/button';

import { Operator } from '@main/store/types';
import { useSession } from '../../hooks/useSession';
import {
  checkVLMSettings,
  LocalSettingsDialog,
} from '@renderer/components/Settings/local';

import computerUseImg from '@resources/home_img/computer_use.png?url';
import browserUseImg from '@resources/home_img/browser_use.png?url';
import { sleep } from '@ui-tars/shared/utils';

import { DragArea } from '../../components/Common/drag';

const Home = () => {
  const navigate = useNavigate();
  const { createSession } = useSession();
  const [localConfig, setLocalConfig] = useState({
    open: false,
    operator: Operator.LocalComputer,
  });

  /** local click logic start */
  const toLocal = async (operator: Operator) => {
    const session = await createSession('新会话', {
      operator: operator,
    });

    navigate('/local', {
      state: {
        operator: operator,
        sessionId: session?.id,
        from: 'home',
      },
    });
  };

  const handleLocalPress = async (operator: Operator) => {
    const hasVLM = await checkVLMSettings();

    if (hasVLM) {
      toLocal(operator);
    } else {
      setLocalConfig({ open: true, operator: operator });
    }
  };

  const handleLocalSettingsSubmit = async () => {
    setLocalConfig({ open: false, operator: localConfig.operator });

    await sleep(200);

    await toLocal(localConfig.operator);
  };

  const handleLocalSettingsClose = () => {
    setLocalConfig({ open: false, operator: localConfig.operator });
  };
  /** local click logic end */

  return (
    <div className="w-full h-full flex flex-col">
      <DragArea></DragArea>
      <div className="w-full h-full flex flex-col items-center justify-center px-10 py-8">
        <h1 className="text-[28px] font-semibold magent-title mt-1 mb-10">
          欢迎使用 MAGENT
        </h1>
        <div className="grid w-full max-w-6xl grid-cols-1 lg:grid-cols-2 gap-10">
          <Card className="w-full py-7">
            <CardHeader className="px-5">
              <CardTitle>电脑操控</CardTitle>
              <CardDescription>
                使用多模态模型，在 AI 的协助下直接在你的电脑上自动化并完成任务。
              </CardDescription>
            </CardHeader>
            <CardContent className="px-5">
              <img
                src={computerUseImg}
                alt=""
                className="w-full h-full aspect-video object-cover rounded-xl border border-border/60 shadow-[0_18px_40px_rgba(20,43,78,0.12)]"
              />
            </CardContent>
            <CardFooter className="gap-3 px-5 flex justify-between border-t border-border/40 pt-5">
              <Button
                onClick={() => handleLocalPress(Operator.LocalComputer)}
                className="w-full"
              >
                使用本地电脑
              </Button>
            </CardFooter>
          </Card>
          <Card className="w-full py-7">
            <CardHeader className="px-5">
              <CardTitle>浏览器操控</CardTitle>
              <CardDescription>
                让多模态模型帮助你自动化浏览器任务，从页面导航到表单填写。
              </CardDescription>
            </CardHeader>
            <CardContent className="px-5">
              <img
                src={browserUseImg}
                alt=""
                className="w-full h-full aspect-video object-cover rounded-xl border border-border/60 shadow-[0_18px_40px_rgba(20,43,78,0.12)]"
              />
            </CardContent>
            <CardFooter className="gap-3 px-5 flex justify-between border-t border-border/40 pt-5">
              <Button
                onClick={() => handleLocalPress(Operator.LocalBrowser)}
                className="w-full"
              >
                使用本地浏览器
              </Button>
            </CardFooter>
          </Card>
        </div>
        <LocalSettingsDialog
          isOpen={localConfig.open}
          onSubmit={handleLocalSettingsSubmit}
          onClose={handleLocalSettingsClose}
        />
      </div>
      <DragArea></DragArea>
    </div>
  );
};

export default Home;
