// Retain the existing private REPORTS_CONFIG declaration above these functions.
function doGet(e) {
  return ContentService
    .createTextOutput("CONNECTED");
}

function doPost(e) {
  let lock;

  try {
    if (!e || !e.postData || !e.postData.contents) {
      throw new Error("لم يتم إرسال البيانات");
    }

    const body = JSON.parse(e.postData.contents);

    const token = PropertiesService
      .getScriptProperties()
      .getProperty(REPORTS_CONFIG.tokenProperty);

    if (!token || body.token !== token) {
      throw new Error("UNAUTHORIZED");
    }

    if (body.type !== "reports" || typeof body.dryRun !== "boolean") {
      throw new Error("INVALID_TYPE");
    }

    lock = LockService.getScriptLock();
    lock.waitLock(30000);

    const result = reportsApply_(body);

    return reportsResponse_({
      ok: true,
      ...result
    });

  } catch (error) {
    const reasons = [
      ['UNAUTHORIZED','UNAUTHORIZED'],['عدد الجهات','ROW_COUNT'],
      ['جهة غير مطابقة','NAME'],['اسم مكرر','DUPLICATE'],['جهة مكررة','DUPLICATE'],
      ['الإجمالي','TOTALS'],['قيمة غير','VALUE'],['فشل التحقق','VERIFY'],
      ['يوجد تقرير أحدث','STALE'],['تاريخ','BAD_DATE'],['لم يتم العثور','SHEET'],
      ['توزيع','FORMAT'],['INVALID_TYPE','FORMAT']
    ];
    const code = reasons.find(pair=>String(error.message).startsWith(pair[0]))?.[1] || 'SHEET';
    console.error(code);
    return reportsResponse_({
      ok: false,
      error: code
    });

  } finally {
    if (lock && lock.hasLock()) {
      lock.releaseLock();
    }
  }
}

function reportsApply_(body) {
  const cfg = REPORTS_CONFIG;

  if (
    typeof body.date !== "string" ||
    !/^\d{4}-\d{2}-\d{2}$/.test(body.date)
  ) {
    throw new Error("تاريخ التقرير غير صحيح");
  }

  const date = new Date(
    body.date + "T00:00:00+03:00"
  );

  if (
    isNaN(date.getTime()) ||
    Utilities.formatDate(
      date, cfg.timezone, "yyyy-MM-dd"
    ) !== body.date
  ) {
    throw new Error("تاريخ غير صالح");
  }

  if (
    !Array.isArray(body.rows) ||
    body.rows.length !==
      cfg.mainCount + cfg.extraCount
  ) {
    throw new Error("عدد الجهات يجب أن يكون 32");
  }

  const ss = SpreadsheetApp.openById(
    cfg.spreadsheetId
  );

  const sheet = ss.getSheetByName(cfg.sheetName);

  if (!sheet) {
    throw new Error("لم يتم العثور على الورقة");
  }

  const lastRow = sheet.getLastRow();

  if (lastRow < 33) {
    throw new Error("الجدول فارغ");
  }

  const current = sheet
    .getRange(2, 1, 32, 12)
    .getValues();

  const names = new Map();

  current.forEach((row, index) => {
    const name = reportsNormalize_(row[0]);

    if (!name) return;

    if (names.has(name)) {
      throw new Error(
        "اسم مكرر في الجدول: " + row[0]
      );
    }

    names.set(name, {
      rowNumber: index + 2,
      values: row
    });
  });

  const totals = {
    late: 0,
    open: 0,
    reopened: 0,
    other: 0
  };

  const usedRows = new Set();
  const updates = [];

  let mainCount = 0;
  let extraCount = 0;

  body.rows.forEach(item => {
    const name = reportsNormalize_(item.name);

    if (!name || !names.has(name)) {
      throw new Error(
        "جهة غير مطابقة: " + item.name
      );
    }

    if (
      name === "الامانه" ||
      name === "امانه منطقه حائل" ||
      name === "امانه حائل"
    ) {
      throw new Error("صف الأمانة مستبعد");
    }

    const target = names.get(name);
    const row = target.rowNumber;

    if (usedRows.has(row)) {
      throw new Error(
        "جهة مكررة في التقرير: " + item.name
      );
    }

    usedRows.add(row);

    // نطاقات الجدول حسب الكود الأصلي
    const isMain = row >= 2 && row <= 26;
    const isExtra = row >= 27 && row <= 33;

    if (!isMain && !isExtra) {
      throw new Error(
        "الصف خارج نطاق التحديث: " + row
      );
    }

    if ((item.group === "main" && !isMain) || (item.group === "extra" && !isExtra)) throw new Error("توزيع");
    const fields = isMain
      ? ["late", "open", "reopened", "other"]
      : ["late", "open"];

    fields.forEach(key => {
      if (
        !Number.isSafeInteger(item[key]) ||
        item[key] < 0
      ) {
        throw new Error(
          "قيمة غير صحيحة: " +
          item.name + " / " + key
        );
      }
    });

    const oldDate = target.values[11];

    if (oldDate !== "" && oldDate !== null) {
      let previous;

      if (oldDate instanceof Date) {
        previous = Utilities.formatDate(
          oldDate,
          cfg.timezone,
          "yyyy-MM-dd"
        );
      } else if (
        /^\d{4}-\d{2}-\d{2}$/.test(
          String(oldDate)
        )
      ) {
        previous = String(oldDate);
      } else {
        throw new Error(
          "تاريخ سابق غير قابل للتحقق: " +
          item.name
        );
      }

      if (previous > body.date) {
        throw new Error(
          "يوجد تقرير أحدث: " + item.name
        );
      }
    }

    if (isMain) {
      mainCount++;

      fields.forEach(key => {
        totals[key] += item[key];
      });
    } else {
      extraCount++;
    }

    updates.push({
      row: row,
      name: item.name,
      values: fields.map(key => item[key])
    });
  });

  if (
    mainCount !== cfg.mainCount ||
    extraCount !== cfg.extraCount
  ) {
    throw new Error("توزيع الجهات غير مطابق");
  }

  Object.keys(totals).forEach(key => {
    if (
      !body.totals ||
      body.totals[key] !== totals[key]
    ) {
      throw new Error(
        "الإجمالي غير مطابق: " + key
      );
    }
  });

  // اختبار دون كتابة
  if (body.dryRun === true) {
    return {
      dryRun: true,
      date: body.date,
      matchedRows: updates.length,
      totals: totals
    };
  }

  // حفظ نسخة من الخلايا قبل الكتابة
  if (body.date !== Utilities.formatDate(new Date(),cfg.timezone,"yyyy-MM-dd"))
    throw new Error("تاريخ");
  const backups = updates.map(item => ({
    row: item.row,
    values: sheet.getRange(
      item.row, 2, 1, item.values.length
    ).getValues(),
    date: sheet.getRange(
      item.row, 12
    ).getValue()
  }));

  try {
    updates.forEach(item => {
      sheet.getRange(
        item.row, 2, 1, item.values.length
      ).setValues([item.values]);

      sheet.getRange(
        item.row, 12
      ).setValue(date);
    });

    SpreadsheetApp.flush();

    // التحقق من الكتابة الفعلية
    updates.forEach(item => {
      const actual = sheet.getRange(
        item.row, 2, 1, item.values.length
      ).getValues()[0];

      const actualDate = sheet.getRange(
        item.row, 12
      ).getValue();

      if (
        actual.some(
          (value, i) => value !== item.values[i]
        )
      ) {
        throw new Error(
          "فشل التحقق من الأرقام: " + item.name
        );
      }

      if (
        !(actualDate instanceof Date) ||
        Utilities.formatDate(
          actualDate,
          cfg.timezone,
          "yyyy-MM-dd"
        ) !== body.date
      ) {
        throw new Error(
          "فشل التحقق من التاريخ: " + item.name
        );
      }
    });

  } catch (error) {
    // محاولة استرجاع القيم السابقة
    backups.forEach(item => {
      sheet.getRange(
        item.row, 2, 1, item.values[0].length
      ).setValues(item.values);

      sheet.getRange(
        item.row, 12
      ).setValue(item.date);
    });

    SpreadsheetApp.flush();
    throw error;
  }

  return {
    verified: true,
    date: body.date,
    updatedRows: updates.length,
    mainRows: mainCount,
    extraRows: extraCount,
    totals: totals
  };
}


function reportsNormalize_(value) {
  const name = String(value || "")
    .normalize("NFKC")
    .replace(/اإل|األ|اال/g, "الا")
    .replace(/والسالمة/g, "والسلامة")
    .replace(/[\u064B-\u065F\u0670]/g, "")
    .replace(/[\u200B-\u200F\u202A-\u202E]/g, "")
    .replace(/ـ/g, "")
    .replace(/[أإآ]/g, "ا")
    .replace(/ة/g, "ه")
    .replace(/ى/g, "ي")
    .replace(/\s+/g, " ")
    .trim();

  const aliases = {
    "اداره التجهيزات": "التجهيزات",
    "اداره صيانه المرافق": "صيانه المرافق",
    "الاداره العامه للحدائق والتجميل": "الحدائق",
    "اداره المشاريع": "المشاريع"
  };

  return (aliases[name] || name)
    .replace(/^بلديه\s*/, "")
    .replace(/^(مدينه|محافظه)\s+/, "");
}


function reportsResponse_(data) {
  return ContentService
    .createTextOutput(JSON.stringify(data))
    .setMimeType(ContentService.MimeType.JSON);
}
