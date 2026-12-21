import { createApp } from 'vue'
import App from './App.vue'
import router from './router'
import { setUnauthorizedHandler, redirectToLogin } from './api/client'
import { clearAuth } from './stores/auth'
import './stores/theme'   // ⚠️ 必须在挂载前 import：它在模块初始化时同步写 <html data-theme>
import './styles/tokens.css'
import './styles/app.css'

// 任意请求 401（会话过期）→ 清状态 + 回登录页（带回跳）。
// 在这里接线而不是在 client.js 里 import store：避免 client ↔ store 循环依赖。
setUnauthorizedHandler(() => {
  clearAuth()
  redirectToLogin()
})

// v11 扁平化：卡片不再加载指针聚光监听，指针事件只留给真实交互。
// v13：移除全局按压涟漪与监听，交互动效只保留有明确状态含义的反馈。
createApp(App).use(router).mount('#app')
