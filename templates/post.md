---
# 文章标题（必填）
title: '在这里填写文章标题'
# 一句话摘要，会显示在首页卡片、搜索结果与 SEO 描述中（必填）
description: '用一两句话概括这篇文章的核心内容。'
# 发布日期，支持 YYYY-MM-DD 或带时区的 ISO 时间（必填）
pubDate: 2026-11-28T00:00:00+09:00
# 最近更新日期（可选，不能早于 pubDate）
# updatedDate: 2026-11-29T00:00:00+09:00
# 可选封面图（支持 /uploads/... 路径或相对图片路径，不填则不显示封面）
# heroImage: '/uploads/cover.webp'
# 文章分类，建议使用：技术 / 随笔 / 兴趣（必填）
category: '技术'
# 文章标签列表（可选）
tags: ['笔记']
# 草稿标记：true 仅在本地开发预览可见，发布前改为 false
draft: true
# 是否标记为推荐文章（可选）
featured: false
---

从这里开始写正文。支持标准 Markdown、GFM 表格、GitHub 风格标注块、代码块标题与 KaTeX 数学公式。

## 第一节小标题

写下你的想法。行内公式示例：$E = mc^2$。

> [!NOTE] 补充说明
> 标注块支持 `NOTE`、`TIP`、`IMPORTANT`、`WARNING`、`CAUTION` 五种语义类型。

```ts title="example.ts"
export const greet = (name: string): string => `Hello, ${name}!`;
```
