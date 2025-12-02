"use client";

import React, { useEffect, useState } from "react";
import {
  getAuth,
  onAuthStateChanged,
  GoogleAuthProvider,
  signInWithPopup,
} from "firebase/auth";
import { db } from "../../firebase/clientAppPhysics";
import FlowchartPhysicsMapAvg, {
  Unit,
  Problem,
} from "../../components/FlowchartPhysicsMapAvg";
import DetailPanelPhysicsAvg from "../../components/DetailPanelPhysicsAvg";
import {
  collection,
  getDocs,
  doc,
  getDoc,
  getFirestore,
} from "firebase/firestore";

/* MUI imports for sortable table */
import Box from "@mui/material/Box";
import Paper from "@mui/material/Paper";
import Table from "@mui/material/Table";
import TableBody from "@mui/material/TableBody";
import TableCell from "@mui/material/TableCell";
import TableContainer from "@mui/material/TableContainer";
import TableHead from "@mui/material/TableHead";
import TablePagination from "@mui/material/TablePagination";
import TableRow from "@mui/material/TableRow";
import TableSortLabel from "@mui/material/TableSortLabel";
import Toolbar from "@mui/material/Toolbar";
import Typography from "@mui/material/Typography";
import Checkbox from "@mui/material/Checkbox";
import FormControlLabel from "@mui/material/FormControlLabel";
import Switch from "@mui/material/Switch";
import { visuallyHidden } from "@mui/utils";
import CloseIcon from "@mui/icons-material/Close";

export default function TeacherPage() {
  const [authed, setAuthed] = useState(false);
  const [input, setInput] = useState("");
  const [error, setError] = useState("");
  const ADMIN_PASSWORD = "teacher";

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (input === ADMIN_PASSWORD) {
      setAuthed(true);
      setError("");
    } else {
      setError("パスワードが違います");
    }
  };

  if (!authed) {
    return (
      <div style={{ padding: 40 }}>
        <h2>教員用ダッシュボード閲覧</h2>
        <form onSubmit={handleSubmit}>
          <input
            type="password"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="パスワード"
            style={{ fontSize: 18, padding: 8 }}
          />
          <button type="submit" style={{ marginLeft: 12, fontSize: 18 }}>
            ログイン
          </button>
        </form>
        {error && <div style={{ color: "red", marginTop: 8 }}>{error}</div>}
      </div>
    );
  }

  return <TeacherDashboard />;
}

interface UserData {
  uid: string;
  email: string;
  studentId?: string;
  name?: string;
  class?: string;
  learningLog: any[];
  problemRecords: any[];
  unitPriorities: any[];
  problemRecordsDocNames?: string[];
  unitPrioritiesDocNames?: string[];
}

function TeacherDashboard() {
  const [users, setUsers] = useState<UserData[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [selectedUser, setSelectedUser] = useState<UserData | null>(null);
  const [user, setUser] = useState<any>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [logAnalysisUser, setLogAnalysisUser] = useState<UserData | null>(null); // 追加

  // 問題・ユニットのID→表示名マップ
  const [problemIdMap, setProblemIdMap] = useState<{ [id: string]: string }>(
    {}
  );
  const [unitIdMap, setUnitIdMap] = useState<{ [id: string]: string }>({});
  const [allUnitPriorities, setAllUnitPriorities] = useState<
    { id: string; name: string; priority: number }[]
  >([]);
  const [units, setUnits] = useState<Unit[]>([]);
  const [problems, setProblems] = useState<Problem[]>([]);
  const [unitPriorityMap, setUnitPriorityMap] = useState<{
    [unitId: string]: number;
  }>({});
  const [problemStats, setProblemStats] = useState<{
    [problemId: string]: { avgPriority: number; avgAttempts: number };
  }>({});
  const [selectedUnitId, setSelectedUnitId] = useState<string | null>(null);

  useEffect(() => {
    const auth = getAuth();
    const unsubscribe = onAuthStateChanged(auth, (currentUser) => {
      setUser(currentUser);
      setAuthLoading(false);
    });
    return () => unsubscribe();
  }, []);

  useEffect(() => {
    if (!user) return;
    const fetchData = async () => {
      setLoading(true);
      // problems, unitsのID→表示名マップを作成
      // problems, units取得
      const problemsSnap = await getDocs(collection(db, "problems"));
      const problemMap: { [id: string]: string } = {};
      const problemsArr: Problem[] = [];
      problemsSnap.forEach((doc) => {
        const data = doc.data();
        problemMap[doc.id] = data.ProblemNumber || doc.id;
        // ProblemNumberは文字列のまま保持
        problemsArr.push({
          id: doc.id,
          UnitID: data.UnitID,
          ProblemNumber: data.ProblemNumber ?? "",
          imagePath: data.imagePath,
          DependsOn: data.DependsOn,
          page: data.page,
        });
      });
      setProblemIdMap(problemMap);
      setProblems(problemsArr);

      const unitsSnap = await getDocs(collection(db, "units"));
      const unitMap: { [id: string]: string } = {};
      const unitsArr: Unit[] = [];
      unitsSnap.forEach((doc) => {
        const data = doc.data();
        unitMap[doc.id] = data.UnitName || doc.id;
        // PosX,PosYを数値型に変換
        unitsArr.push({
          id: doc.id,
          UnitName: data.UnitName,
          DependsOn: data.DependsOn,
          PosX: Number(data.PosX),
          PosY: Number(data.PosY),
          imagePath: data.imagePath,
          group: data.group,
        });
      });
      setUnitIdMap(unitMap);
      setUnits(unitsArr);

      // 各ユーザーのunitPriorities・problemRecords取得後、全unit/problemのpriority/attempts平均を集計
      const usersCol = collection(db, "users");
      const usersSnap = await getDocs(usersCol);
      const userList: UserData[] = [];
      // unitId→priority[]
      const unitPriorityMapTmp: { [id: string]: number[] } = {};
      // problemId→priority[], attempts[]
      const problemPriorityMap: { [id: string]: number[] } = {};
      const problemAttemptsMap: { [id: string]: number[] } = {};
      for (const userDoc of usersSnap.docs) {
        const userData = userDoc.data();
        // studentData対応
        const studentId =
          userData.studentData?.studentId || userData.studentId || "";
        const name = userData.studentData?.name || userData.name || "";
        const studentClass =
          userData.studentData?.class || userData.class || "";
        // learningLog
        const learningLogSnap = await getDocs(
          collection(userDoc.ref, "learningLog")
        );
        const learningLog = learningLogSnap.docs.map((d) => {
          const log = d.data();
          return {
            ...log,
            problemId: problemMap[log.problemId] || log.problemId,
          };
        });
        // problemRecords
        const problemRecordsSnap = await getDocs(
          collection(userDoc.ref, "problemRecords")
        );
        const problemRecords = problemRecordsSnap.docs.map((d) => d.data());
        const problemRecordsDocNames = problemRecordsSnap.docs.map(
          (d) => problemMap[d.id] || d.id
        );
        // problemごとにpriority, attemptsを集計
        problemRecordsSnap.docs.forEach((d) => {
          const rec = d.data();
          const pid = d.id;
          if (!problemPriorityMap[pid]) problemPriorityMap[pid] = [];
          if (!problemAttemptsMap[pid]) problemAttemptsMap[pid] = [];
          if (typeof rec.probremPriority === "number")
            problemPriorityMap[pid].push(rec.probremPriority);
          if (typeof rec.attempts === "number")
            problemAttemptsMap[pid].push(rec.attempts);
        });
        // unitPriorities
        const unitPrioritiesSnap = await getDocs(
          collection(userDoc.ref, "unitPriorities")
        );
        const unitPriorities = unitPrioritiesSnap.docs.map((d) => d.data());
        const unitPrioritiesDocNames = unitPrioritiesSnap.docs.map(
          (d) => unitMap[d.id] || d.id
        );
        // 集計用: unitIdごとにpriorityを配列で保存
        unitPrioritiesSnap.docs.forEach((d) => {
          const unitId = d.id;
          const priority = d.data().priority;
          if (!unitPriorityMapTmp[unitId]) unitPriorityMapTmp[unitId] = [];
          unitPriorityMapTmp[unitId].push(priority);
        });
        userList.push({
          uid: userDoc.id,
          email: userData.email || "(no email)",
          studentId,
          name,
          class: studentClass,
          learningLog,
          problemRecords,
          problemRecordsDocNames,
          unitPriorities,
          unitPrioritiesDocNames,
        });
      }
      // 各unitのpriority平均を計算
      const allUnitsWithPriority = unitsArr.map((u) => {
        const arr = unitPriorityMapTmp[u.id] || [];
        const avg =
          arr.length > 0 ? arr.reduce((a, b) => a + b, 0) / arr.length : 0;
        // nameプロパティも付与
        return { ...u, name: u.UnitName, priority: avg };
      });
      setAllUnitPriorities(allUnitsWithPriority);
      // unitPriorityMap: unitId→平均
      const unitPriorityMapObj: { [unitId: string]: number } = {};
      allUnitsWithPriority.forEach((u) => {
        unitPriorityMapObj[u.id] = u.priority;
      });
      setUnitPriorityMap(unitPriorityMapObj);
      // problemStats: problemId→{avgPriority, avgAttempts}
      const problemStatsObj: {
        [problemId: string]: { avgPriority: number; avgAttempts: number };
      } = {};
      problemsArr.forEach((p) => {
        const arrP = problemPriorityMap[p.id] || [];
        const arrA = problemAttemptsMap[p.id] || [];
        const avgP =
          arrP.length > 0 ? arrP.reduce((a, b) => a + b, 0) / arrP.length : 0;
        const avgA =
          arrA.length > 0 ? arrA.reduce((a, b) => a + b, 0) / arrA.length : 0;
        problemStatsObj[p.id] = { avgPriority: avgP, avgAttempts: avgA };
      });
      setProblemStats(problemStatsObj);
      setUsers(userList);
      setLoading(false);
    };
    fetchData();
  }, [user]);

  const excludeEmails = [
    "t2430082@gl.cc.uec.ac.jp",
    "n-urata@seig-boys.jp",
    "masa.tkg.1218@gmail.com",
    "tmtmwork68@gmail.com",
    "r-morohashi@seig-boys.jp",
    // ここに非表示にしたいメールアドレスを追加
  ];

  // 検索フィルタ（部分一致: クラス・学籍番号・名前）
  const filteredUsers = users
    .filter((u) => !excludeEmails.includes(u.email))
    .filter((u) => {
      const s = search.trim().toLowerCase();
      if (!s) return true; // 検索欄が空なら全員表示
      return (
        (u.class && u.class.toLowerCase().includes(s)) ||
        (u.studentId && u.studentId.toLowerCase().includes(s)) ||
        (u.name && u.name.toLowerCase().includes(s))
      );
    });

  /* --- MUI テーブル用ロジック --- */
  type Row = {
    uid: string;
    class?: string;
    studentId?: string;
    name?: string;
    email: string;
    learningCount: number;
    problemCount: number;
  };

  type Order = "asc" | "desc";

  function descendingComparator<T>(a: T, b: T, orderBy: keyof T) {
    const av = (a as any)[orderBy];
    const bv = (b as any)[orderBy];
    // undefined/null を末尾にソートする (安定かつ安全)
    if (av == null && bv == null) return 0;
    if (av == null) return 1;
    if (bv == null) return -1;
    if (bv < av) return -1;
    if (bv > av) return 1;
    return 0;
  }

  function getComparator(
    order: Order,
    orderBy: keyof Row
  ): (a: Row, b: Row) => number {
    return order === "desc"
      ? (a, b) => descendingComparator(a, b, orderBy)
      : (a, b) => -descendingComparator(a, b, orderBy);
  }

  const [order, setOrder] = useState<Order>("asc");
  const [orderBy, setOrderBy] = useState<keyof Row>("name");
  const [selectedIds, setSelectedIds] = useState<readonly string[]>([]);
  const [page, setPage] = useState(0);
  const [rowsPerPage, setRowsPerPage] = useState(10);
  const [dense, setDense] = useState(false);

  const rows: Row[] = filteredUsers.map((u) => ({
    uid: u.uid,
    class: u.class,
    studentId: u.studentId,
    name: u.name,
    email: u.email,
    learningCount: u.learningLog?.length ?? 0,
    problemCount: u.problemRecords?.length ?? 0,
  }));

  const handleRequestSort = (
    event: React.MouseEvent<unknown>,
    property: keyof Row
  ) => {
    const isAsc = orderBy === property && order === "asc";
    setOrder(isAsc ? "desc" : "asc");
    setOrderBy(property);
  };

  const handleSelectAllClick = (event: React.ChangeEvent<HTMLInputElement>) => {
    if (event.target.checked) {
      const newSelecteds = rows.map((n) => n.uid);
      setSelectedIds(newSelecteds);
      return;
    }
    setSelectedIds([]);
  };

  const handleClick = (event: React.MouseEvent<unknown>, uid: string) => {
    const selectedIndex = selectedIds.indexOf(uid);
    let newSelected: readonly string[] = [];

    if (selectedIndex === -1) {
      newSelected = newSelected.concat(selectedIds, uid);
    } else if (selectedIndex === 0) {
      newSelected = newSelected.concat(selectedIds.slice(1));
    } else if (selectedIndex === selectedIds.length - 1) {
      newSelected = newSelected.concat(selectedIds.slice(0, -1));
    } else if (selectedIndex > 0) {
      newSelected = newSelected.concat(
        selectedIds.slice(0, selectedIndex),
        selectedIds.slice(selectedIndex + 1)
      );
    }
    setSelectedIds(newSelected);
  };

  const handleChangePage = (event: unknown, newPage: number) => {
    setPage(newPage);
  };

  const handleChangeRowsPerPage = (
    event: React.ChangeEvent<HTMLInputElement>
  ) => {
    setRowsPerPage(parseInt(event.target.value, 10));
    setPage(0);
  };

  const handleChangeDense = (event: React.ChangeEvent<HTMLInputElement>) => {
    setDense(event.target.checked);
  };

  const emptyRows =
    page > 0 ? Math.max(0, (1 + page) * rowsPerPage - rows.length) : 0;

  const visibleRows = React.useMemo(
    () =>
      [...rows]
        .sort(getComparator(order, orderBy as keyof Row))
        .slice(page * rowsPerPage, page * rowsPerPage + rowsPerPage),
    [rows, order, orderBy, page, rowsPerPage]
  );

  function EnhancedTableHead(props: {
    numSelected: number;
    onSelectAllClick: (e: React.ChangeEvent<HTMLInputElement>) => void;
    order: Order;
    orderBy: keyof Row;
    onRequestSort: (e: React.MouseEvent<unknown>, property: keyof Row) => void;
    rowCount: number;
  }) {
    const {
      onSelectAllClick,
      order,
      orderBy,
      numSelected,
      rowCount,
      onRequestSort,
    } = props;
    const headCells: { id: keyof Row; numeric?: boolean; label: string }[] = [
      { id: "class", label: "クラス" },
      { id: "studentId", label: "学籍番号" },
      { id: "name", label: "名前" },
      { id: "email", label: "メールアドレス" },
      { id: "learningCount", numeric: true, label: "学習記録件数" },
      { id: "problemCount", numeric: true, label: "問題記録件数" },
    ];
    const createSortHandler =
      (property: keyof Row) => (event: React.MouseEvent<unknown>) => {
        onRequestSort(event, property);
      };

    return (
      <TableHead>
        <TableRow>
          <TableCell padding="checkbox">
            <Checkbox
              color="primary"
              indeterminate={numSelected > 0 && numSelected < rowCount}
              checked={rowCount > 0 && numSelected === rowCount}
              onChange={onSelectAllClick}
              inputProps={{ "aria-label": "select all users" }}
            />
          </TableCell>
          {headCells.map((hc) => (
            <TableCell
              key={String(hc.id)}
              align={hc.numeric ? "right" : "left"}
              sortDirection={orderBy === hc.id ? order : false}
            >
              <TableSortLabel
                active={orderBy === hc.id}
                direction={orderBy === hc.id ? order : "asc"}
                onClick={createSortHandler(hc.id)}
              >
                {hc.label}
                {orderBy === hc.id ? (
                  <Box component="span" sx={visuallyHidden}>
                    {order === "desc"
                      ? "sorted descending"
                      : "sorted ascending"}
                  </Box>
                ) : null}
              </TableSortLabel>
            </TableCell>
          ))}
          <TableCell>詳細</TableCell>
        </TableRow>
      </TableHead>
    );
  }

  function EnhancedToolbar({ numSelected }: { numSelected: number }) {
    return (
      <Toolbar
        sx={{
          pl: { sm: 2 },
          pr: { xs: 1, sm: 1 },
        }}
      >
        {numSelected > 0 ? (
          <Typography
            sx={{ flex: "1 1 100%" }}
            color="inherit"
            variant="subtitle1"
            component="div"
          >
            {numSelected} selected
          </Typography>
        ) : (
          <Typography
            sx={{ flex: "1 1 100%" }}
            variant="h6"
            id="tableTitle"
            component="div"
          >
            ユーザー一覧
          </Typography>
        )}
      </Toolbar>
    );
  }

  if (authLoading) return <div>Loading...</div>;
  if (!user) {
    return (
      <div style={{ padding: 24 }}>
        <h1>教員用ダッシュボード</h1>
        <button
          onClick={async () => {
            const provider = new GoogleAuthProvider();
            await signInWithPopup(getAuth(), provider);
          }}
          style={{
            fontSize: 18,
            padding: "10px 24px",
            background: "#4285F4",
            color: "#fff",
            border: "none",
            borderRadius: 4,
            cursor: "pointer",
          }}
        >
          Googleアカウントでログイン
        </button>
      </div>
    );
  }

  return (
    <div style={{ padding: 24 }}>
      <h1>教員用ダッシュボード</h1>
      <div style={{ marginBottom: 32 }}>
        <h3>全ユーザー平均マップ</h3>
        <div style={{ position: "relative" }}>
          <FlowchartPhysicsMapAvg
            units={units}
            problems={problems}
            unitPriorityMap={unitPriorityMap}
            problemStats={problemStats}
            onUnitClick={(unitId) => setSelectedUnitId(unitId)}
          />
          {selectedUnitId && (
            <DetailPanelPhysicsAvg
              unitName={
                units.find((u) => u.id === selectedUnitId)?.UnitName || ""
              }
              problems={problems
                .filter((p) => p.UnitID === selectedUnitId)
                .map((p) => ({
                  problemNumber:
                    p.ProblemNumber !== undefined && p.ProblemNumber !== null
                      ? String(p.ProblemNumber)
                      : "",
                  avgPriority: problemStats[p.id]?.avgPriority ?? 0,
                  avgAttempts: problemStats[p.id]?.avgAttempts ?? 0,
                  imagePath: p.imagePath ?? "",
                  dependsOn: p.DependsOn ?? p.DependsOn ?? "",
                }))}
              units={units}
              onClose={() => setSelectedUnitId(null)}
              onUnitNodeClick={(unitId) => setSelectedUnitId(unitId)}
            />
          )}
        </div>
      </div>
      <div style={{ marginBottom: 16 }}>
        <input
          type="text"
          placeholder="クラス・学籍番号・名前で検索"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          style={{ fontSize: 16, padding: 6, width: 260 }}
        />
      </div>
      {loading ? (
        <div>読み込み中...</div>
      ) : logAnalysisUser ? (
        <LogAnalysisPanel
          user={logAnalysisUser}
          units={units}
          problems={problems}
          onBack={() => setLogAnalysisUser(null)}
          problemIdMap={problemIdMap} // 追加
        />
      ) : selectedUser ? (
        <div style={{ marginBottom: 24 }}>
          <button
            onClick={() => setSelectedUser(null)}
            style={{ marginBottom: 12 }}
          >
            ← 一覧に戻る
          </button>
          <h2>
            {selectedUser.name || "(名前なし)"}（{selectedUser.studentId || "-"}
            ）{selectedUser.class ? ` / クラス: ${selectedUser.class}` : ""}
          </h2>
          <div>メール: {selectedUser.email}</div>

          {/* ▼ログ分析画面に移動ボタン追加 */}
          <button
            style={{
              margin: "16px 0",
              background: "#eee",
              padding: "8px 16px",
              border: "1px solid #ccc",
              borderRadius: 4,
              cursor: "pointer",
            }}
            onClick={() => setLogAnalysisUser(selectedUser)}
          >
            ログ分析画面に移動
          </button>
          {/* ▲ここまで追加 */}

          {/* --- ここから：指定問題列テーブルを表示 --- */}
          <div style={{ marginTop: 16, marginBottom: 24 }}>
            <h3>指定問題別記録</h3>
            <ProblemColumnsTable
              user={selectedUser}
              targets={[
                "133 (2)",
                "基本例題16 (1)",
                "基本例題16 (2)",
                "基本例題17 (1)",
                "基本例題17 (2)",
                "136 (1)",
              ]}
            />
          </div>
          {/* --- ここまで --- */}

          <div style={{ marginTop: 24 }}>
            <h3>learningLog</h3>
            <LearningLogTable data={selectedUser.learningLog} />
            <h3>problemRecords</h3>
            <ProblemRecordsTable
              data={selectedUser.problemRecords}
              docNames={selectedUser.problemRecordsDocNames || []}
            />
            <h3>unitPriorities</h3>
            <UnitPrioritiesTable
              data={selectedUser.unitPriorities}
              docNames={selectedUser.unitPrioritiesDocNames || []}
            />
          </div>
        </div>
      ) : (
        // --- ここから生徒一覧テーブル ---
        <Box sx={{ width: "100%" }}>
          <Paper sx={{ width: "100%", mb: 2 }}>
            <EnhancedToolbar numSelected={selectedIds.length} />
            <TableContainer>
              <Table
                sx={{ minWidth: 750 }}
                size={dense ? "small" : "medium"}
                aria-label="ユーザー一覧"
              >
                <EnhancedTableHead
                  numSelected={selectedIds.length}
                  order={order}
                  orderBy={orderBy}
                  onSelectAllClick={handleSelectAllClick}
                  onRequestSort={handleRequestSort}
                  rowCount={rows.length}
                />
                <TableBody>
                  {visibleRows.map((row, index) => {
                    const isItemSelected = selectedIds.indexOf(row.uid) !== -1;
                    const labelId = `enhanced-table-checkbox-${index}`;
                    return (
                      <TableRow
                        hover
                        onClick={(event) => handleClick(event, row.uid)}
                        role="checkbox"
                        aria-checked={isItemSelected}
                        tabIndex={-1}
                        key={row.uid}
                        selected={isItemSelected}
                        sx={{ cursor: "pointer" }}
                      >
                        <TableCell padding="checkbox">
                          <Checkbox
                            color="primary"
                            checked={isItemSelected}
                            inputProps={{
                              "aria-labelledby": labelId,
                            }}
                          />
                        </TableCell>
                        <TableCell>{row.class}</TableCell>
                        <TableCell>{row.studentId}</TableCell>
                        <TableCell>{row.name}</TableCell>
                        <TableCell>{row.email}</TableCell>
                        <TableCell align="right">{row.learningCount}</TableCell>
                        <TableCell align="right">{row.problemCount}</TableCell>
                        <TableCell>
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              const u = users.find((u) => u.uid === row.uid);
                              if (u) setSelectedUser(u);
                            }}
                            style={{
                              padding: "4px 12px",
                              fontSize: 14,
                              borderRadius: 4,
                              border: "1px solid #ccc",
                              background: "#f5f5f5",
                              cursor: "pointer",
                            }}
                          >
                            表示
                          </button>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                  {emptyRows > 0 && (
                    <TableRow style={{ height: (dense ? 33 : 53) * emptyRows }}>
                      <TableCell colSpan={8} />
                    </TableRow>
                  )}
                </TableBody>
              </Table>
            </TableContainer>
            <TablePagination
              rowsPerPageOptions={[10, 25, 50]}
              component="div"
              count={rows.length}
              rowsPerPage={rowsPerPage}
              page={page}
              onPageChange={handleChangePage}
              onRowsPerPageChange={handleChangeRowsPerPage}
            />
          </Paper>
          <FormControlLabel
            control={<Switch checked={dense} onChange={handleChangeDense} />}
            label="行を詰めて表示"
          />
        </Box>
        // --- ここまで生徒一覧テーブル ---
      )}
      <Box sx={{ width: "100%" }}>{/* ...省略... */}</Box>
    </div>
  );
}

// ...existing imports...

// --- ログ分析画面パネル ---
function LogAnalysisPanel({
  user,
  units,
  problems,
  onBack,
  problemIdMap,
}: {
  user: UserData;
  units: Unit[];
  problems: Problem[];
  onBack: () => void;
  problemIdMap: { [id: string]: string };
}) {
  const [selectedLogIdx, setSelectedLogIdx] = useState<number | null>(null);
  const [selectedUnitId, setSelectedUnitId] = useState<string | null>(null);

  // LearningLogをtimestamp昇順で並べる
  const sortedLearningLog = React.useMemo(() => {
    return [...(user.learningLog || [])].sort(
      (a, b) =>
        ((a.timestamp?.seconds ?? 0) as number) -
        ((b.timestamp?.seconds ?? 0) as number)
    );
  }, [user.learningLog]);

  // 表示名→Firestore IDの逆引きマップ
  const displayToIdMap = React.useMemo(() => {
    const map: { [display: string]: string } = {};
    Object.entries(problemIdMap).forEach(([id, display]) => {
      map[display] = id;
    });
    return map;
  }, [problemIdMap]);

  const selectedProblemId = React.useMemo(() => {
    if (selectedLogIdx == null) return null;
    // Firestore IDでなければ変換
    let pid = sortedLearningLog[selectedLogIdx]?.problemId;
    if (!problems.find((p) => p.id === pid) && displayToIdMap[pid]) {
      pid = displayToIdMap[pid];
    }
    return pid;
  }, [selectedLogIdx, sortedLearningLog, problems, displayToIdMap]);

  const highlightedUnitId = React.useMemo(() => {
    if (!selectedProblemId) return null;
    const prob = problems.find((p) => p.id === selectedProblemId);
    return prob?.UnitID ?? null;
  }, [selectedProblemId, problems]);

  // --- シミュレーション関数 ---
  function simulateRecordsAndUnitPriorities(logs: any[], upToIdx: number) {
    // 初期化
    const records: {
      [problemId: string]: {
        attempts: number;
        probremPriority: number;
        history: any[];
      };
    } = {};
    problems.forEach((p) => {
      records[p.id] = { attempts: 0, probremPriority: 0, history: [] };
    });

    // ユニット優先度
    const unitPriorityMap: { [unitId: string]: number } = {};

    // ログを順に適用
    for (let i = 0; i <= upToIdx; i++) {
      const log = logs[i];
      // Firestore IDでなければ変換
      let problemId = log.problemId;
      if (
        !problems.find((p) => p.id === problemId) &&
        displayToIdMap[problemId]
      ) {
        problemId = displayToIdMap[problemId];
      }
      const scs = log.scs;
      const scsReason = log.scsReason;

      const currentProblem = problems.find((p) => p.id === problemId);
      if (!currentProblem) continue;
      const currentUnit = units.find((u) => u.id === currentProblem.UnitID);
      if (!currentUnit) continue;

      // レコード初期化
      if (!records[problemId]) {
        records[problemId] = { attempts: 0, probremPriority: 0, history: [] };
      }
      records[problemId].attempts += 1;
      let newPriority = records[problemId].probremPriority;

      // "正解（完璧）"
      if (scs === "正解（完璧）") {
        newPriority = 0;
        records[problemId].history.push({
          scs,
          scsReason,
          timestamp: log.timestamp,
        });
      }
      // "たまたま解けたが微妙"
      else if (scsReason === "たまたま解けたが微妙") {
        newPriority = Math.min(newPriority + 1, 4);
        records[problemId].history.push({
          scs,
          scsReason,
          timestamp: log.timestamp,
        });
        for (const p of problems) {
          if (p.UnitID === currentUnit.id && p.id !== problemId) {
            const record = records[p.id];
            if (
              !record ||
              (record.attempts === 0 &&
                (!record.history || record.history.length === 0))
            ) {
              records[p.id] = { attempts: 0, history: [], probremPriority: 1 };
              continue;
            }
            const lastScs =
              record.history.length > 0
                ? record.history[record.history.length - 1].scs
                : undefined;
            if (lastScs !== "正解（完璧）") {
              record.probremPriority = Math.min(record.probremPriority + 1, 4);
            }
          }
        }
      }
      // "時間がかかってしまった"
      else if (scsReason === "時間がかかってしまった") {
        newPriority = Math.min(newPriority + 1, 4);
        records[problemId].history.push({
          scs,
          scsReason,
          timestamp: log.timestamp,
        });
      }
      // "計算ミスなどの惜しい間違い方をした"
      else if (scsReason === "計算ミスなどの惜しい間違い方をした") {
        newPriority = Math.min(newPriority + 1, 4);
        records[problemId].history.push({
          scs,
          scsReason,
          timestamp: log.timestamp,
        });
      }
      // "理解したので次は解けそう"
      else if (scsReason === "理解したので次は解けそう") {
        newPriority = Math.min(newPriority + 2, 4);
        // 関連unit
        const relatedUnitIds = [currentUnit.id];
        if (currentUnit.DependsOn) {
          relatedUnitIds.push(
            ...String(currentUnit.DependsOn)
              .split(",")
              .map((id) => id.trim())
          );
        }
        if (currentProblem.DependsOn) {
          relatedUnitIds.push(
            ...String(currentProblem.DependsOn)
              .split(",")
              .map((id) => id.trim())
          );
        }
        const uniqueRelatedUnitIds = Array.from(new Set(relatedUnitIds));
        for (const relatedUnitId of uniqueRelatedUnitIds) {
          for (const p of problems) {
            if (p.UnitID === relatedUnitId && p.id !== problemId) {
              const record = records[p.id];
              const lastScs =
                record && record.history.length > 0
                  ? record.history[record.history.length - 1].scs
                  : undefined;
              if (
                !record ||
                (record.attempts === 0 &&
                  (!record.history || record.history.length === 0))
              ) {
                const prevPriority =
                  record && typeof record.probremPriority === "number"
                    ? record.probremPriority
                    : 0;
                records[p.id] = {
                  attempts: 0,
                  history: [],
                  probremPriority: Math.min((prevPriority || 0) + 1, 4),
                };
              } else if (lastScs !== "正解（完璧）") {
                record.probremPriority = Math.min(
                  (record.probremPriority || 0) + 1,
                  4
                );
              }
            }
          }
        }
        records[problemId].history.push({
          scs,
          scsReason,
          timestamp: log.timestamp,
        });
      }
      // "不正解（まだまだ）"
      else if (scs === "不正解（まだまだ）") {
        newPriority = Math.min(newPriority + 2, 4);
        const relatedUnitIds = [currentUnit.id];
        if (currentUnit.DependsOn) {
          relatedUnitIds.push(
            ...String(currentUnit.DependsOn)
              .split(",")
              .map((id) => id.trim())
          );
        }
        if (currentProblem.DependsOn) {
          relatedUnitIds.push(
            ...String(currentProblem.DependsOn)
              .split(",")
              .map((id) => id.trim())
          );
        }
        const uniqueRelatedUnitIds = Array.from(new Set(relatedUnitIds));
        for (const relatedUnitId of uniqueRelatedUnitIds) {
          for (const p of problems) {
            if (p.UnitID === relatedUnitId && p.id !== problemId) {
              const record = records[p.id];
              const lastScs =
                record && record.history.length > 0
                  ? record.history[record.history.length - 1].scs
                  : undefined;
              const addValue = relatedUnitId === currentUnit.id ? 1 : 2;
              if (
                !record ||
                (record.attempts === 0 &&
                  (!record.history || record.history.length === 0))
              ) {
                const prevPriority =
                  record && typeof record.probremPriority === "number"
                    ? record.probremPriority
                    : 0;
                records[p.id] = {
                  attempts: 0,
                  history: [],
                  probremPriority: Math.min((prevPriority || 0) + addValue, 4),
                };
              } else if (lastScs !== "正解（完璧）") {
                record.probremPriority = Math.min(
                  (record.probremPriority || 0) + 2,
                  4
                );
              }
            }
          }
        }
        records[problemId].history.push({
          scs,
          scsReason,
          timestamp: log.timestamp,
        });
        records[problemId].probremPriority = newPriority;
      } else {
        records[problemId].history.push({
          scs,
          scsReason,
          timestamp: log.timestamp,
        });
      }
      records[problemId].probremPriority = newPriority;
    }

    // ユニットごとのpriority計算
    units.forEach((unit) => {
      const problemsInUnit = problems
        .filter((p) => p.UnitID === unit.id)
        .map((p) => p.id);
      let sum = 0;
      let count = 0;
      problemsInUnit.forEach((pid) => {
        if (
          records[pid] &&
          (records[pid].probremPriority > 0 || (records[pid].attempts || 0) > 0)
        ) {
          sum += records[pid].probremPriority;
          count++;
        }
      });
      if (count > 0) {
        unitPriorityMap[unit.id] = Math.min(sum / count, 4);
      } else {
        unitPriorityMap[unit.id] = 0;
      }
    });

    // 問題ごとのpriority/attempts
    const problemStats: {
      [problemId: string]: { avgPriority: number; avgAttempts: number };
    } = {};
    problems.forEach((p) => {
      problemStats[p.id] = {
        avgPriority: records[p.id]?.probremPriority ?? 0,
        avgAttempts: records[p.id]?.attempts ?? 0,
      };
    });

    return { unitPriorityMap, problemStats };
  }

  // snapshot: 選択中のログまでシミュレーション
  const snapshot = React.useMemo(() => {
    if (selectedLogIdx == null) return null;
    return simulateRecordsAndUnitPriorities(sortedLearningLog, selectedLogIdx);
  }, [selectedLogIdx, sortedLearningLog, problems, units]);

  // ★unitPriorityが0より大きいunitの問題を解いた回数をカウント
  const countSolvedInHighPriorityUnits = React.useMemo(() => {
    if (selectedLogIdx == null) return 0;
    // 初期化
    const records: {
      [problemId: string]: {
        attempts: number;
        probremPriority: number;
        history: any[];
      };
    } = {};
    problems.forEach((p) => {
      records[p.id] = { attempts: 0, probremPriority: 0, history: [] };
    });
    const unitPriorityMap: { [unitId: string]: number } = {};
    let count = 0;

    for (let i = 0; i <= selectedLogIdx; i++) {
      let log = sortedLearningLog[i];
      let problemId = log.problemId;
      if (
        !problems.find((p) => p.id === problemId) &&
        displayToIdMap[problemId]
      ) {
        problemId = displayToIdMap[problemId];
      }
      const currentProblem = problems.find((p) => p.id === problemId);
      if (!currentProblem) continue;
      const currentUnit = units.find((u) => u.id === currentProblem.UnitID);
      if (!currentUnit) continue;

      // ★priority計算前に「今解くunitのpriorityが0より大きい」ならカウント
      if (unitPriorityMap[currentUnit.id] > 0) {
        count++;
      }

      // ↓simulateRecordsAndUnitPrioritiesと同じpriority計算ロジック
      records[problemId].attempts += 1;
      let newPriority = records[problemId].probremPriority;
      const scs = log.scs;
      const scsReason = log.scsReason;

      if (scs === "正解（完璧）") {
        newPriority = 0;
        records[problemId].history.push({
          scs,
          scsReason,
          timestamp: log.timestamp,
        });
      } else if (scsReason === "たまたま解けたが微妙") {
        newPriority = Math.min(newPriority + 1, 4);
        records[problemId].history.push({
          scs,
          scsReason,
          timestamp: log.timestamp,
        });
        for (const p of problems) {
          if (p.UnitID === currentUnit.id && p.id !== problemId) {
            const record = records[p.id];
            if (
              !record ||
              (record.attempts === 0 &&
                (!record.history || record.history.length === 0))
            ) {
              records[p.id] = { attempts: 0, history: [], probremPriority: 1 };
              continue;
            }
            const lastScs =
              record.history.length > 0
                ? record.history[record.history.length - 1].scs
                : undefined;
            if (lastScs !== "正解（完璧）") {
              record.probremPriority = Math.min(record.probremPriority + 1, 4);
            }
          }
        }
      } else if (scsReason === "時間がかかってしまった") {
        newPriority = Math.min(newPriority + 1, 4);
        records[problemId].history.push({
          scs,
          scsReason,
          timestamp: log.timestamp,
        });
      } else if (scsReason === "計算ミスなどの惜しい間違い方をした") {
        newPriority = Math.min(newPriority + 1, 4);
        records[problemId].history.push({
          scs,
          scsReason,
          timestamp: log.timestamp,
        });
      } else if (scsReason === "理解したので次は解けそう") {
        newPriority = Math.min(newPriority + 2, 4);
        const relatedUnitIds = [currentUnit.id];
        if (currentUnit.DependsOn) {
          relatedUnitIds.push(
            ...String(currentUnit.DependsOn)
              .split(",")
              .map((id) => id.trim())
          );
        }
        if (currentProblem.DependsOn) {
          relatedUnitIds.push(
            ...String(currentProblem.DependsOn)
              .split(",")
              .map((id) => id.trim())
          );
        }
        const uniqueRelatedUnitIds = Array.from(new Set(relatedUnitIds));
        for (const relatedUnitId of uniqueRelatedUnitIds) {
          for (const p of problems) {
            if (p.UnitID === relatedUnitId && p.id !== problemId) {
              const record = records[p.id];
              const lastScs =
                record && record.history.length > 0
                  ? record.history[record.history.length - 1].scs
                  : undefined;
              if (
                !record ||
                (record.attempts === 0 &&
                  (!record.history || record.history.length === 0))
              ) {
                const prevPriority =
                  record && typeof record.probremPriority === "number"
                    ? record.probremPriority
                    : 0;
                records[p.id] = {
                  attempts: 0,
                  history: [],
                  probremPriority: Math.min((prevPriority || 0) + 1, 4),
                };
              } else if (lastScs !== "正解（完璧）") {
                record.probremPriority = Math.min(
                  (record.probremPriority || 0) + 1,
                  4
                );
              }
            }
          }
        }
        records[problemId].history.push({
          scs,
          scsReason,
          timestamp: log.timestamp,
        });
      } else if (scs === "不正解（まだまだ）") {
        newPriority = Math.min(newPriority + 2, 4);
        const relatedUnitIds = [currentUnit.id];
        if (currentUnit.DependsOn) {
          relatedUnitIds.push(
            ...String(currentUnit.DependsOn)
              .split(",")
              .map((id) => id.trim())
          );
        }
        if (currentProblem.DependsOn) {
          relatedUnitIds.push(
            ...String(currentProblem.DependsOn)
              .split(",")
              .map((id) => id.trim())
          );
        }
        const uniqueRelatedUnitIds = Array.from(new Set(relatedUnitIds));
        for (const relatedUnitId of uniqueRelatedUnitIds) {
          for (const p of problems) {
            if (p.UnitID === relatedUnitId && p.id !== problemId) {
              const record = records[p.id];
              const lastScs =
                record && record.history.length > 0
                  ? record.history[record.history.length - 1].scs
                  : undefined;
              const addValue = relatedUnitId === currentUnit.id ? 1 : 2;
              if (
                !record ||
                (record.attempts === 0 &&
                  (!record.history || record.history.length === 0))
              ) {
                const prevPriority =
                  record && typeof record.probremPriority === "number"
                    ? record.probremPriority
                    : 0;
                records[p.id] = {
                  attempts: 0,
                  history: [],
                  probremPriority: Math.min((prevPriority || 0) + addValue, 4),
                };
              } else if (lastScs !== "正解（完璧）") {
                record.probremPriority = Math.min(
                  (record.probremPriority || 0) + 2,
                  4
                );
              }
            }
          }
        }
        records[problemId].history.push({
          scs,
          scsReason,
          timestamp: log.timestamp,
        });
        records[problemId].probremPriority = newPriority;
      } else {
        records[problemId].history.push({
          scs,
          scsReason,
          timestamp: log.timestamp,
        });
      }
      records[problemId].probremPriority = newPriority;

      // unitごとのpriority計算
      units.forEach((unit) => {
        const problemsInUnit = problems
          .filter((p) => p.UnitID === unit.id)
          .map((p) => p.id);
        let sum = 0;
        let cnt = 0;
        problemsInUnit.forEach((pid) => {
          if (
            records[pid] &&
            (records[pid].probremPriority > 0 ||
              (records[pid].attempts || 0) > 0)
          ) {
            sum += records[pid].probremPriority;
            cnt++;
          }
        });
        if (cnt > 0) {
          unitPriorityMap[unit.id] = Math.min(sum / cnt, 4);
        } else {
          unitPriorityMap[unit.id] = 0;
        }
      });
    }
    return count;
  }, [selectedLogIdx, sortedLearningLog, problems, units, displayToIdMap]);

  return (
    <div
      style={{
        display: "flex",
        width: "100vw",
        height: "100vh",
        background: "#fff",
        position: "fixed",
        left: 0,
        top: 0,
        zIndex: 1000,
      }}
    >
      {/* 左カラム: フローチャート */}
      <div style={{ flex: 1, minWidth: 0, padding: 32, overflow: "auto" }}>
        <h2>ログ分析画面</h2>
        <div style={{ marginBottom: 12 }}>
          {user.name}（{user.studentId}） / クラス: {user.class}
          <br />
          メール: {user.email}
        </div>
        <div style={{ marginBottom: 24 }}>
          {snapshot ? (
            <>
              <FlowchartPhysicsMapAvg
                units={units}
                problems={problems}
                unitPriorityMap={snapshot.unitPriorityMap}
                problemStats={snapshot.problemStats}
                onUnitClick={setSelectedUnitId}
                highlightedUnitId={highlightedUnitId ?? undefined}
              />
              {selectedUnitId && (
                <DetailPanelPhysicsAvg
                  unitName={
                    units.find((u) => u.id === selectedUnitId)?.UnitName || ""
                  }
                  problems={problems
                    .filter((p) => p.UnitID === selectedUnitId)
                    .map((p) => ({
                      problemNumber:
                        p.ProblemNumber !== undefined &&
                        p.ProblemNumber !== null
                          ? String(p.ProblemNumber)
                          : "",
                      avgPriority:
                        snapshot.problemStats[p.id]?.avgPriority ?? 0,
                      avgAttempts:
                        snapshot.problemStats[p.id]?.avgAttempts ?? 0,
                      imagePath: p.imagePath ?? "",
                      dependsOn: p.DependsOn ?? "",
                    }))}
                  units={units}
                  onClose={() => setSelectedUnitId(null)}
                  onUnitNodeClick={setSelectedUnitId}
                />
              )}
            </>
          ) : (
            <div style={{ color: "#888" }}>
              右のログをクリックすると、その時点の状態を再現します
            </div>
          )}
        </div>
      </div>
      {/* 右カラム: LearningLogテーブル */}
      <div
        style={{
          flex: 1,
          minWidth: 0,
          background: "#fafbfc",
          borderLeft: "1px solid #ddd",
          padding: 24,
          position: "relative",
          overflow: "auto",
        }}
      >
        <button
          onClick={onBack}
          style={{
            position: "absolute",
            top: 16,
            right: 16,
            background: "#fff",
            border: "1px solid #ccc",
            borderRadius: "50%",
            width: 36,
            height: 36,
            cursor: "pointer",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            zIndex: 10,
          }}
          title="閉じる"
        >
          <CloseIcon />
        </button>
        <h3 style={{ marginTop: 0 }}>LearningLog（クリックで再現）</h3>
        <table
          border={1}
          cellPadding={6}
          style={{ width: "100%", background: "#fff" }}
        >
          <thead>
            <tr>
              <th>problemId</th>
              <th>probremPriority</th>
              <th>scs</th>
              <th>scsReason</th>
              <th>timestamp</th>
            </tr>
          </thead>
          <tbody>
            {sortedLearningLog.map((row, i) => (
              <tr
                key={i}
                style={{
                  background: selectedLogIdx === i ? "#ffe" : undefined,
                  cursor: "pointer",
                }}
                onClick={() => setSelectedLogIdx(i)}
              >
                <td>{row.problemId || ""}</td>
                <td>{row.probremPriority ?? ""}</td>
                <td>{row.scs || ""}</td>
                <td>{row.scsReason || ""}</td>
                <td>
                  {row.timestamp
                    ? row.timestamp.seconds
                      ? new Date(row.timestamp.seconds * 1000)
                          .toISOString()
                          .replace("T", " ")
                          .slice(0, 19)
                      : String(row.timestamp)
                    : ""}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <div style={{ color: "#888", fontSize: 13, marginTop: 8 }}>
          ※クリックした行の時点でのフローチャート状態を左に再現します（データは変更されません）
        </div>
        {/* ★ここに追加 */}
        <div style={{ color: "#1976d2", fontWeight: "bold", marginTop: 16 }}>
          unitPriorityが0より大きいunitの問題を解いた回数:{" "}
          {countSolvedInHighPriorityUnits}
        </div>
      </div>
    </div>
  );
}

// 指定問題を列にして該当記録を表示するテーブルコンポーネント
function ProblemColumnsTable({
  user,
  targets,
}: {
  user: UserData;
  targets: string[];
}) {
  // helper: LearningLog の timestamp をフォーマット
  const fmtTime = (t: any) => {
    if (!t) return "";
    if (t.seconds)
      return new Date(t.seconds * 1000)
        .toISOString()
        .replace("T", " ")
        .slice(0, 19);
    return String(t);
  };

  // 各ターゲットごとの learningLog を配列化
  const logsByTarget: any[][] = targets.map((target) =>
    (user.learningLog || []).filter((l) => String(l.problemId) === target)
  );

  // 各ターゲットの最大ログ数（scs を並べる行数決定）
  const maxLogs = logsByTarget.reduce((m, arr) => Math.max(m, arr.length), 0);

  return (
    <table
      border={1}
      cellPadding={6}
      style={{ width: "100%", borderCollapse: "collapse" }}
    >
      <thead>
        <tr>
          {targets.map((t) => (
            <th key={t}>{t}</th>
          ))}
        </tr>
      </thead>
      <tbody>
        {/* 1行目: 既存の詳細（learningLog の各レコード概要 と problemRecords の概要） */}
        <tr>
          {targets.map((target, colIdx) => {
            const logs = logsByTarget[colIdx] || [];

            const recIndex =
              user.problemRecordsDocNames?.findIndex(
                (d) => String(d) === target
              ) ?? -1;
            const rec = recIndex >= 0 ? user.problemRecords?.[recIndex] : null;

            if ((logs?.length ?? 0) === 0 && !rec) return <td key={target} />;

            return (
              <td
                key={target}
                style={{ verticalAlign: "top", whiteSpace: "pre-wrap" }}
              >
                {/* learningLog の各レコードの要約（先頭の 1 件のみ表示） */}
                {logs &&
                  logs.slice(0, 1).map((l: any, i: number) => (
                    <div key={i} style={{ marginBottom: 6 }}>
                      <div>priority: {l.probremPriority ?? ""}</div>
                      <div>scs: {l.scs ?? ""}</div>
                      <div>time: {fmtTime(l.timestamp)}</div>
                    </div>
                  ))}

                {/* problemRecords の要約 */}
                {rec && (
                  <div style={{ marginTop: logs?.length ? 6 : 0 }}>
                    <strong>problemRecords:</strong>
                    <div>attempts: {rec.attempts ?? ""}</div>
                    <div>priority: {rec.probremPriority ?? ""}</div>
                  </div>
                )}
              </td>
            );
          })}
        </tr>

        {/* 2行目以降：各ログの scs を行ごとに並べる */}
        {maxLogs > 0 &&
          Array.from({ length: maxLogs }).map((_, rowIdx) => (
            <tr key={`scs-row-${rowIdx}`}>
              {targets.map((target, colIdx) => {
                const logs = logsByTarget[colIdx] || [];
                const cellScs = logs[rowIdx]?.scs ?? "";
                return <td key={`${target}-scs-${rowIdx}`}>{cellScs}</td>;
              })}
            </tr>
          ))}
      </tbody>
    </table>
  );
}

// learningLogテーブル
function LearningLogTable({ data }: { data: any[] }) {
  if (!data || data.length === 0) return <div>データなし</div>;
  return (
    <table
      border={1}
      cellPadding={6}
      style={{ marginBottom: 24, width: "100%" }}
    >
      <thead>
        <tr>
          <th>problemId</th>
          <th>probremPriority</th>
          <th>scs</th>
          <th>scsReason</th>
          <th>timestamp</th>
        </tr>
      </thead>
      <tbody>
        {data.map((row, i) => (
          <tr key={i}>
            <td>{row.problemId || ""}</td>
            <td>{row.probremPriority ?? ""}</td>
            <td>{row.scs || ""}</td>
            <td>{row.scsReason || ""}</td>
            <td>
              {row.timestamp
                ? row.timestamp.seconds
                  ? new Date(row.timestamp.seconds * 1000)
                      .toISOString()
                      .replace("T", " ")
                      .slice(0, 19)
                  : String(row.timestamp)
                : ""}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

// problemRecordsテーブル
function ProblemRecordsTable({
  data,
  docNames,
}: {
  data: any[];
  docNames: string[];
}) {
  if (!data || data.length === 0) return <div>データなし</div>;
  return (
    <table
      border={1}
      cellPadding={6}
      style={{ marginBottom: 24, width: "100%" }}
    >
      <thead>
        <tr>
          <th>ドキュメント名</th>
          <th>attempts</th>
          <th>probremPriority</th>
        </tr>
      </thead>
      <tbody>
        {data.map((row, i) => (
          <tr key={i}>
            <td>{docNames[i]}</td>
            <td>{row.attempts ?? ""}</td>
            <td>{row.probremPriority ?? ""}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

// unitPrioritiesテーブル
function UnitPrioritiesTable({
  data,
  docNames,
}: {
  data: any[];
  docNames: string[];
}) {
  if (!data || data.length === 0) return <div>データなし</div>;
  return (
    <table
      border={1}
      cellPadding={6}
      style={{ marginBottom: 24, width: "100%" }}
    >
      <thead>
        <tr>
          <th>ドキュメント名</th>
          <th>priority</th>
        </tr>
      </thead>
      <tbody>
        {data.map((row, i) => (
          <tr key={i}>
            <td>{docNames[i]}</td>
            <td>{row.priority ?? ""}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
