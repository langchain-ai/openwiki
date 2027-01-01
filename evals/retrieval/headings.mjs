import { cases as sourceCases, pages as sourcePages } from "./dataset.mjs";

// Each row is a different page. Keep the body and page metadata fixed when
// changing its heading. The last two pages keep short headings in "mixed".
const distractors = [
  [
    "部署方案",
    "为什么",
    "为什么不采用另外的做法",
    "预装运行时可以免去首次启动时下载依赖的步骤。",
  ],
  [
    "通信协议",
    "为什么",
    "客户端为什么不直接复用旧协议",
    "移动端需要在断线后继续发送消息。",
  ],
  [
    "绘图布局",
    "为什么",
    "渲染层为什么这样设计",
    "分层绘制可避免重排整个画布。",
  ],
  [
    "诊断报告",
    "如何",
    "如何读取崩溃报告",
    "崩溃报告的第一行记录了进程退出原因。",
  ],
  [
    "重连策略",
    "怎么",
    "连接中断时怎么恢复会话",
    "服务端会短暂保存尚未确认的消息。",
  ],
  [
    "存储介质",
    "哪里",
    "快照应该放在哪里",
    "测试机使用独立磁盘保存虚拟机快照。",
  ],
  [
    "遥控设备",
    "哪个",
    "切换设备时使用哪个端口",
    "遥控器通过串口与控制板通信。",
  ],
  ["启动顺序", "为什么", "为什么启动前要预热", "预热能让首帧绘制更快。"],
  ["数据格式", "什么", "摘要中包含什么内容", "摘要列出每次渲染的帧率和耗时。"],
];

// Question headings can also be the answer. Keep these controls independent
// of the thirty tasks so that none of the distractors becomes new evidence.
const controls = [
  ["为什么", "客户端重连是为了恢复挂起的会话。", "为什么客户端需要重连？"],
  [
    "为什么不采用另外的做法",
    "内置字体让设备在离线时也能排版。",
    "为什么排版引擎使用内置字体？",
  ],
  [
    "索引为什么每次重建",
    "索引在查询结束后关闭，以免使用过时的页面。",
    "搜索索引保留多久，为什么这样设计？",
  ],
  ["如何更新缓存", "刷新按钮会清理本地副本。", "如何更新缓存？"],
  ["怎么启用离线模式", "断开网络前请先下载地图。", "离线模式怎么启用？"],
  ["哪个模块管理日志", "诊断模块负责日志轮转。", "哪个模块管理日志？"],
  [
    "导出文件包含什么内容",
    "导出文件包含每次请求的时间戳。",
    "导出文件包含什么内容？",
  ],
  ["十万个为什么", "这是一套面向青少年的科普读物。", "十万个为什么是什么书？"],
  ["什么值得买", "商家可在开放平台申请应用密钥。", "什么值得买怎么接入？"],
  ["如何", "这个词用于询问方式。", "如何是什么意思？"],
  ["十万个冷知识", "这是一套问答卡片。"],
  ["十万个冷笑话", "这里展示近期上映的电影。"],
  ["值得买", "本站列出编辑推荐的商品。"],
  ["版本的意思", "版本号区分不同发行批次。"],
];

// Previously unseen questions. Each group searches its own page so that
// changing one control cannot add another valid answer to a different task.
const challenges = {
  topic: [
    ["冷启动", "缓存预热可以降低首次请求的延迟。", "缓存为什么要预热？"],
    ["故障恢复", "迁移失败后可从快照回滚。", "迁移失败后如何回滚？"],
    ["后台任务", "日志由归档服务压缩并转存。", "哪个服务负责日志归档？"],
    ["通知偏好", "静音开关可以关闭桌面提醒。", "桌面提醒怎么关闭？"],
    ["导出规则", "报表只支持导出为表格文件。", "报表支持什么格式？"],
    [
      "保留期限",
      "审计记录只存放三个月以节省磁盘空间。",
      "为什么审计记录只保存三个月？",
    ],
    ["客户端为什么要重启", "更新后重新加载动态库。"],
    ["如何回收空闲连接", "后台定期断开空闲连接。"],
    ["哪个服务负责翻译", "语言服务处理所有翻译请求。"],
    ["怎么关闭自动亮度", "切换到手动调光。"],
    ["什么格式适合打印", "文档打印推荐使用 PDF。"],
    ["渲染为什么要分层", "单独刷新变化区域会更快。"],
  ],
  faq: [
    ["为什么", "防止休眠时未写入磁盘的内容丢失。", "草稿为什么自动保存？"],
    ["如何同步书签", "从账户菜单中开启云端同步。", "如何同步书签？"],
    ["离线词典怎么更新", "连接网络后按下载按钮。", "离线词典怎么更新？"],
    ["什么值得买", "导购平台的合作渠道。", "什么值得买？"],
    ["怎么", "口语中用于询问方式。", "“怎么”是什么意思？"],
    ["哪个", "该疑问词被保留在查询中。", "分词器会过滤掉哪个吗？"],
    ["保存位置", "更改附件存放的目录。"],
    ["自动播放", "进入页面后播放视频。"],
    ["草稿箱", "点击铅笔图标打开编辑器。"],
    ["草稿列表", "按名称排列。"],
    ["同步设置", "选择是否同步阅读进度。"],
    ["值得买的书", "年度好书推荐。"],
  ],
};

function section(file, heading, body) {
  return {
    anchor: heading,
    ref: `openwiki/${file}#${heading}`,
    text: `## ${heading}\n\n${body}`,
  };
}

export function headings() {
  const cases = [];
  const pages = new Map();
  function add(corpus, file, title, sections) {
    pages.set(corpus + file, { lang: corpus, file, title, sections });
  }
  for (const form of ["neutral", "bare", "long", "mixed"]) {
    for (const page of sourcePages.values()) {
      if (page.lang === "zh") add(form, page.file, page.title, page.sections);
    }
    distractors.forEach(([neutral, bare, long, body], i) => {
      const file = `architecture/note-${i}.md`;
      const heading = { neutral, bare, long, mixed: i < 7 ? long : bare }[form];
      add(form, file, "工程笔记", [section(file, heading, body)]);
    });
    for (const c of sourceCases) {
      if (c.lang !== "zh" || c.form !== "question") continue;
      cases.push({
        ...c,
        id: c.id + "-" + form,
        corpus: form,
        split: "headings",
        form,
      });
    }
  }

  function addQuestions(form, file, title, examples) {
    const sections = examples.map(([heading, body]) =>
      section(file, heading, body),
    );
    add(form, file, title, sections);
    examples.forEach(([, , query], i) => {
      if (!query) return;
      const id = `zh-${form}-${i}`;
      cases.push({
        id,
        task: id,
        lang: "zh",
        corpus: form,
        split: "headings",
        form,
        query,
        evidence: [sections[i]],
      });
    });
  }
  addQuestions("control", "architecture/faq.md", "常见问题", controls);
  for (const [form, examples] of Object.entries(challenges)) {
    addQuestions(form, `architecture/${form}.md`, "使用指南", examples);
  }
  return { pages, cases };
}
