import { createApp } from 'vue'
import App from './App.vue'
import router from './router'
import { setUnauthorizedHandler, redirectToLogin } from './api/client'
import { clearAuth } from './stores/auth'
import { installSpotlight } from './composables/spotlight'
import './stores/theme'   // ⚠️ 必须在挂载前 import：它在模块初始化时同步写 <html data-theme>
import './styles/tokens.css'
import './styles/app.css'

// 任意请求 401（会话过期）→ 清状态 + 回登录页（带回跳）。
// 在这里接线而不是在 client.js 里 import store：避免 client ↔ store 循环依赖。
setUnauthorizedHandler(() => {
  clearAuth()
  redirectToLogin()
})

// 卡片聚光（v9 质感层）：一个全局指针监听，把坐标写进被扫到那张卡的 `--mx/--my`。
// 只在浏览器里装（系统开着「减少动态效果」时它自己会退化成空函数）。
installSpotlight()

createApp(App).use(router).mount('#app')
