# Kern的SillyTavern主题仓库

## 主题一览

### Panopticon-Psi

- 新拟物 & 航天复古未来风
- PC/手机双端；PC宽屏侧边栏
- 亮暗双色

![Preview1](themes/Panopticon-Psi/preview1.png)
![Preview2](themes/Panopticon-Psi/preview2.png)
![Preview3](themes/Panopticon-Psi/preview3.png)


## 开发

```bash
# 安装依赖
pnpm install

# 构建所有主题（输出到 dist/ 目录）
pnpm run build

# 监听模式（修改 SCSS 或 manifest 时自动增量重新编译）
pnpm run watch

# 仅构建指定主题
node scripts/build.js themes/Panopticon-Psi/dark

# 压缩输出 CSS
node scripts/build.js --minify

# 指定输出目录
node scripts/build.js --out-dir=./custom_dist

# 发布发行版
pnpm release Panopticon-Psi [patch/minor/major]

pnpm release Panopticon-Psi 1.1.4
```
