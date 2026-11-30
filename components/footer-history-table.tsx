import { formatDate } from '@/lib/f1/time';
import { releaseHistory } from '@/lib/release-history';

export interface FooterHistoryVersion {
  id: string;
  sha: string;
  timestamp: string;
  subject: string;
}

const commitUrl = 'https://github.com/xiong1915/apex-v3-web/commit/';

export function FooterHistoryTable({ current }: { current: FooterHistoryVersion }) {
  return <>
    <p className="history-caption">根据 GitHub 主分支更新记录整理，同次合并不重复列出。日期统一为北京时间，当前版本显示构建日期。</p>
    <div className="history-scroll" tabIndex={0} role="region" aria-label="网站升级历史，可滚动查看">
      <table>
        <caption className="sr-only">tikeai 从首次建立至今的版本与升级内容</caption>
        <thead><tr><th scope="col">版本</th><th scope="col">日期</th><th scope="col">升级内容</th></tr></thead>
        <tbody>
          <tr className="history-current">
            <th scope="row">
              <span>当前版本</span>
              {current.sha ? <a href={commitUrl + current.sha} target="_blank" rel="noopener noreferrer"><code>{current.id}</code> ↗</a> : <code>{current.id}</code>}
            </th>
            <td>{current.timestamp ? <time dateTime={current.timestamp}>{formatDate(current.timestamp)}</time> : '构建日期待提供'}</td>
            <td>{current.subject || '当前部署构建，历史更新见下方记录。'}</td>
          </tr>
          {releaseHistory.map(entry => <tr key={entry.sha}>
            <th scope="row">
              <span>{entry.version}</span>
              <a href={commitUrl + entry.sha} target="_blank" rel="noopener noreferrer"><code>{entry.sha.slice(0, 7)}</code> ↗</a>
            </th>
            <td><time dateTime={entry.date}>{formatDate(entry.date)}</time></td>
            <td>{entry.summary}</td>
          </tr>)}
        </tbody>
      </table>
    </div>
  </>;
}
