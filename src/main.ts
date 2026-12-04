import { createApp } from "vue";
import App from "./App.vue";
import ToolboxWindow from "./components/ToolboxWindow.vue";
import "./assets/theme.css";

// 独立 MD 小工具箱窗口复用同一前端入口，按 URL 参数分流
const params = new URLSearchParams(window.location.search);
if (params.get("window") === "toolbox") {
  createApp(ToolboxWindow).mount("#app");
} else {
  createApp(App).mount("#app");
}
