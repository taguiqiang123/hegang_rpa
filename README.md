# 东北开放世界：鹤岗篇 (`hegang-open-world`)

基于 Three.js、Rapier WASM 与 Vue 3 构建的鹤岗主题第三人称 3D 开放世界网页游戏项目。

## 技术栈

- **3D 渲染**：Three.js (`three`)
- **物理引擎**：Rapier WASM (`@dimforge/rapier3d-compat`)
- **界面与状态管理**：Vue 3 (`vue`) + Pinia (`pinia`)
- **工程化与构建**：Vite (`vite`) + TypeScript (`typescript`, `vue-tsc`)

## 快速开始

```bash
# 安装依赖
pnpm install

# 启动开发服务器（默认端口 5173）
pnpm dev

# 类型检查与生产构建
pnpm build

# 预览生产构建产物
pnpm preview
```

## 目录结构

- `src/game/`：游戏核心循环 (`core/`)、物理 (`physics/`)、相机 (`camera/`)、人物与车辆控制 (`entities/`)、交通系统 (`ai/`)、城市与天气 (`world/`)、任务 (`gameplay/`)、音频 (`audio/`)、存档 (`save/`)
- `src/ui/`：Vue 3 HUD、暂停/主菜单、小地图、机构弹窗与 Pinia 状态 (`store/`)
- `public/`：鹤岗街景建筑/人物/车辆/设施 GLB 模型与路面 PBR 贴图
- `scripts/`：3D 资产处理与导出脚本 (`build_assets.py`、`prepare_opensource_assets.py`)
