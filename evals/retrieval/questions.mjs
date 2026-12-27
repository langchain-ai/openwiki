import { addContextCases, mixedContext } from "./context.mjs";

// A separate corpus per scenario keeps competing titles and BM25 statistics
// independent. Each query has a single reviewed answer.
export function questions(split = "questions") {
  if (split === "context-mixed")
    return mixedContext([questions(), questions("context")]);
  const cases = [],
    corpora = new Map();
  function add(id, queries, docs, answer) {
    let evidence;
    for (const [name, [title, description, ...items]] of Object.entries(docs)) {
      const file = name + ".md";
      const source =
        name === "architecture/guide" ? "guide.md" : "src/" + name + ".ts";
      const metadata = description
        ? [
            "---",
            "type: guide",
            "title: " + title,
            "description: " + description,
            ...(split === "context"
              ? []
              : [
                  "sources:",
                  "  - id: source",
                  "    resource: repo://" + source,
                ]),
            "---",
            "",
          ].join("\n")
        : "";
      const sections = items.map(([heading, body]) => {
        const anchor = heading.replace(/[，？（）]/gu, "");
        const section = {
          anchor,
          ref: "openwiki/" + file + "#" + anchor,
          text: "## " + heading + "\n\n" + body,
        };
        if (heading === answer[0] && body === answer[1]) evidence = section;
        return section;
      });
      corpora.set(id + file, { lang: id, file, title, metadata, sections });
    }
    if (!evidence) throw new Error("Missing answer for " + id);
    queries.forEach((query, i) =>
      cases.push({
        id: `zh-${id}-${i}`,
        task: "zh-" + id,
        lang: "zh",
        corpus: id,
        form: "question",
        split,
        query,
        evidence: [evidence],
      }),
    );
  }
  if (split === "context") {
    addContextCases(add);
    return { pages: corpora, cases };
  }

  function singlePage(id, queries, title, description, items) {
    const file = description ? "architecture/guide" : "architecture/faq";
    add(id, queries, { [file]: [title, description, ...items] }, items[0]);
  }
  singlePage(
    "books",
    [
      "十万个为什么适合几岁孩子阅读？",
      "请问十万个为什么适合几岁孩子阅读？",
      "十万个为什么适合多大孩子阅读？",
      "十万个为什么推荐几岁孩子阅读？",
    ],
    "少儿图书馆",
    "选书与借阅指南",
    [
      ["十万个为什么", "建议八到十二岁的学生独立阅读，低年级可以由家长陪读。"],
      ["小王子适合几岁孩子阅读？", "九岁以上。"],
      ["安徒生童话适合几岁孩子阅读？", "六岁以上。"],
      ["西游记适合几岁孩子阅读？", "原著建议初中再读。"],
      ["小熊维尼适合几岁孩子阅读？", "可以从五岁开始。"],
      ["昆虫记适合几岁孩子阅读？", "建议小学高年级。"],
      ["图书借阅", "请携带读者证。"],
      ["亲子共读", "家长可以陪同入馆。"],
      ["少儿阅览室", "位于一楼东南角。"],
      ["电子书", "支持在线阅读。"],
      ["新书推荐", "每月一日更新。"],
      ["拼音读物", "按主题分类。"],
      ["漫画", "仅限馆内翻阅。"],
      ["科普", "推荐先从绘本开始。"],
      ["有声书", "请自备耳机。"],
      ["读书会", "活动每周举办一次。"],
      ["暑期活动", "凭学生证免费报名。"],
      ["绘本", "每人限借两本。"],
      ["外语读物", "二楼有英文原版书。"],
      ["古典文学", "按朝代排列。"],
      ["在线续借", "请登录读者账号。"],
      ["书目检索", "可按作品名搜索。"],
    ],
  );

  singlePage(
    "setup",
    [
      "如何开启双重验证？",
      "如何开启双重验证功能？",
      "账户如何开启双重验证？",
      "我如何开启双重验证？",
    ],
    "账号安全",
    "账户常见问题",
    [
      [
        "如何开启双重验证？",
        "在个人资料页选择安全设置，点击添加身份验证器。用手机扫描二维码，再输入六位动态口令确认绑定。将恢复码保存在安全位置，方便更换设备时找回账户。手机端用户可从设置中进入个人资料页，网页端用户可从右上角头像菜单进入。如果你的账户由组织管理，可能需要联系管理员申请修改权限。",
      ],
      ["开启双重验证失败", "请检查设备时间。"],
    ],
  );

  singlePage(
    "table",
    [
      "表怎么批量删除？",
      "数据表怎么批量删除？",
      "表怎么批量删除呢？",
      "请问表怎么批量删除？",
    ],
    "数据库控制台常见问题",
    null,
    [
      [
        "表怎么删除",
        "按住 Shift 多选目标数据表，右键点击「移除所选表」并确认。",
      ],
      ["批量删除用户", "先收回角色。"],
      ["批量删除备份", "选择历史快照。"],
      ["批量删除角色", "取消成员关联。"],
      ["批量删除实例", "先停止服务。"],
      ["批量删除连接", "从收藏夹移除地址。"],
      ["切换语言", "打开偏好设置。"],
      ["导入数据", "选择本地文件。"],
      ["新建连接", "输入地址和端口。"],
      ["导出结果", "选择文件格式。"],
      ["查看版本", "打开关于页面。"],
      ["预览数据", "展示前一百行。"],
      ["执行脚本", "按下运行按钮。"],
      ["重置密码", "请联系管理员。"],
      ["日志位置", "打开数据目录。"],
      ["复制语句", "右键选择复制。"],
    ],
  );

  singlePage(
    "brand",
    [
      "华为什么时候推送更新？",
      "华为什么时间推送更新？",
      "请问华为什么时候推送更新？",
      "华为什么时候会推送更新？",
    ],
    "系统升级计划",
    null,
    [
      ["华为什么时候升级", "鸿蒙用户将在六月一日收到新版。"],
      ["小米什么时候推送更新", "七月一日。"],
      ["三星什么时候推送更新", "八月一日。"],
      ["苹果什么时候推送更新", "九月一日。"],
      ["荣耀什么时候推送更新", "十月一日。"],
      ["魅族什么时候推送更新", "十一月一日。"],
      ["安装流程", "请先备份。"],
      ["版本查询", "查看关于页面。"],
      ["存储要求", "预留足够空间。"],
      ["网络环境", "请在无线网下载。"],
      ["兼容机型", "见系统列表。"],
      ["归档版本", "仅面向开发者。"],
      ["日志反馈", "请通过邮件发送。"],
      ["申请测试", "在线填写问卷。"],
      ["界面预览", "查看新品发布会。"],
      ["下载速度", "服务繁忙时需要排队。"],
    ],
  );

  const orderQueries = [
    "订单为什么会被取消？",
    "我的订单为什么会被取消？",
    "订单为什么被取消了？",
    "已提交的订单为什么会被取消？",
  ];
  const pages = (heading) => ({
    cancel: [
      "订单自动取消",
      "超时规则",
      [heading, "下单后十五分钟内未付款，系统会自动取消订单。"],
    ],
    orders: [
      "订单管理",
      "下单和支付",
      ["为什么需要验证？", "大额支付须先验证手机号。"],
      ["为什么不能修改地址？", "打包后无法变更收货地址。"],
      ["为什么不能合并？", "不同仓库分别安排发货。"],
      ["为什么不能使用余额？", "跨境支付需要信用卡。"],
    ],
    refunds: [
      "售后流程",
      "退款和退货",
      ["被取消的订单怎么退款？", "款项按原路退回。"],
      ["被取消的订单如何恢复？", "只能重新购买。"],
      ["被取消的订单还能评价吗？", "只有完成收货后才能评价。"],
      ["被取消的订单可以删除吗？", "可以在列表里隐藏。"],
      ["被取消的订单在哪查看？", "在历史记录里筛选。"],
    ],
  });

  for (const [id, heading] of [
    ["reason", "为什么自动取消？"],
    ["bare", "为什么"],
  ]) {
    const docs = pages(heading);
    add(id, orderQueries, docs, docs.cancel[2]);
  }
  return { pages: corpora, cases };
}
