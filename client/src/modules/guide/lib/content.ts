import { TranslateFn } from '@/shared/hooks/useLocale'
import {
  GridIcon,
  HandIcon,
  HelpIcon,
  KeyboardIcon,
  NodesIcon,
  PanelIcon,
  PencilIcon,
  PlayIcon,
  PlusIcon,
  SelectBoxIcon,
  ShareIcon,
  TableIcon,
  ZoomIcon,
} from '@/shared/components/ui/icons'
import { GuideContent } from './types'

export function buildGuide(t: TranslateFn): GuideContent {
  return {
    hero: {
      title: t('Hướng dẫn sử dụng', 'User guide'),
      lead: t(
        'Dựng luồng xử lý dữ liệu bằng cách kéo, thả và nối các node. Trang này gom mọi thao tác trên canvas, kèm ảnh động minh họa.',
        'Build data workflows by dragging, dropping and connecting nodes. This page covers every canvas action, with short animated demos.',
      ),
      media: {
        kind: 'gif',
        alt: t('Dựng xong một pipeline đầu tiên', 'Building a first pipeline from start to finish'),
        caption: t('Từ canvas trống đến lần chạy đầu tiên', 'From an empty canvas to a first run'),
        src: '/guide/hero.gif',
      },
    },
    sections: [
      {
        id: 'interface',
        title: t('Làm quen giao diện', 'Know the layout'),
        lead: t('Màn hình soạn thảo có bốn vùng chính.', 'The editor has four main areas.'),
        icon: GridIcon,
        category: 'IO',
        media: [
          {
            kind: 'image',
            alt: t('Ảnh chú thích các vùng của màn hình soạn thảo', 'Annotated screenshot of the editor areas'),
            caption: t('Thanh công cụ trái, canvas, bảng dưới và thanh trên', 'Tools sidebar, canvas, bottom panel and top bar'),
            src: '/guide/interface.png',
          },
        ],
        steps: [
          t('Thanh bên trái có thư viện Nodes và danh sách Tài nguyên.', 'The left sidebar holds the Nodes library and your Resources.'),
          t('Canvas ở giữa là nơi bạn đặt và nối các node.', 'The canvas in the middle is where you place and connect nodes.'),
          t('Bảng bên dưới có các tab Lỗi, Chạy và Xem trước.', 'The bottom panel has the Errors, Run and Preview tabs.'),
          t('Thanh trên có Chia sẻ, trạng thái lưu, nút Chạy và menu trợ giúp (?) chứa các thao tác JSON.', 'The top bar has Share, the save status, the Run button and the help (?) menu with the JSON actions.'),
        ],
        ordered: true,
        shortcuts: ['sidebar', 'panel'],
        note: t('Pipeline được lưu tự động. Trạng thái “Đã lưu” hiện ở thanh trên.', 'Your pipeline saves automatically. The “Saved” status shows in the top bar.'),
      },
      {
        id: 'quick-start',
        title: t('Bắt đầu nhanh', 'Quick start'),
        lead: t('Năm bước để chạy pipeline đầu tiên.', 'Five steps to your first run.'),
        icon: PlayIcon,
        category: 'Transform',
        media: [
          {
            kind: 'gif',
            alt: t('Thêm, nối, thiết lập và chạy pipeline', 'Adding, connecting, setting up and running a pipeline'),
            caption: t('Thêm, nối, thiết lập, kiểm tra, chạy', 'Add, connect, set up, check, run'),
            src: '/guide/quick-start.gif',
          },
        ],
        ordered: true,
        steps: [
          t('Kéo các node bạn cần từ thư viện bên trái lên canvas.', 'Drag the nodes you need from the left library onto the canvas.'),
          t('Nối chúng từ trái sang phải theo thứ tự xử lý.', 'Connect them from left to right in processing order.'),
          t('Nhấp hai lần vào từng node để điền thiết lập.', 'Click each node twice to fill in its settings.'),
          t('Mở tab Lỗi để chắc rằng pipeline không còn vấn đề.', 'Open the Errors tab to make sure nothing is wrong.'),
          t('Bấm Chạy rồi theo dõi tiến độ ở tab Chạy.', 'Press Run and follow progress in the Run tab.'),
        ],
        shortcuts: ['run'],
        note: t('Mỗi node là một bước xử lý, ví dụ đọc dữ liệu, lọc, ghép hoặc sắp xếp.', 'Each node is one processing step, such as reading data, filtering, joining or sorting.'),
      },
      {
        id: 'add-nodes',
        title: t('Thêm node', 'Add nodes'),
        lead: t('Đặt node lên canvas từ thư viện.', 'Place nodes on the canvas from the library.'),
        icon: PlusIcon,
        category: 'IO',
        media: [
          {
            kind: 'gif',
            alt: t('Kéo một node từ thư viện thả lên canvas', 'Dragging a node from the library onto the canvas'),
            caption: t('Kéo và thả', 'Drag and drop'),
            src: '/guide/add-nodes-drag.gif',
          },
          {
            kind: 'gif',
            alt: t('Tìm node bằng phím /', 'Searching for a node with the / key'),
            caption: t('Tìm nhanh bằng phím /', 'Quick search with the / key'),
            src: '/guide/add-nodes-search.gif',
          },
        ],
        steps: [
          t('Kéo một node từ tab Nodes rồi thả lên canvas.', 'Drag a node from the Nodes tab and drop it on the canvas.'),
          t('Nhấn / để chuyển ngay tới ô tìm kiếm.', 'Press / to jump straight to the search box.'),
          t('Rê chuột lên một node trong thư viện để xem nó cần thiết lập gì, nhận gì vào và trả gì ra.', 'Hover a node in the library to see what it needs, takes in and gives out.'),
          t('Cần một bước riêng? Dùng nút tạo node tùy chỉnh mới trong nhóm node tùy chỉnh.', 'Need a step of your own? Use the new custom node button in the custom nodes group.'),
        ],
        keys: [{ label: t('Tìm node', 'Search nodes'), combos: ['/'] }],
        note: t('Tài khoản chỉ xem không thêm được node.', 'View-only accounts cannot add nodes.'),
        mobile: t('Chạm vào một node trong thư viện để thêm lên canvas. Thư viện tự đóng lại sau đó.', 'Tap a node in the library to add it to the canvas. The library closes afterwards.'),
      },
      {
        id: 'connect',
        title: t('Nối các node', 'Connect nodes'),
        lead: t('Đường nối cho dữ liệu đi từ node này sang node kế tiếp.', 'A connection sends data from one node to the next.'),
        icon: NodesIcon,
        category: 'Merge',
        media: [
          {
            kind: 'gif',
            alt: t('Kéo từ chấm bên phải sang chấm bên trái của node kế tiếp', 'Dragging from the right dot to the left dot of the next node'),
            caption: t('Nối hai node', 'Connecting two nodes'),
            src: '/guide/connect.gif',
          },
        ],
        steps: [
          t('Kéo từ chấm bên phải của node trước tới chấm bên trái của node sau.', 'Drag from the right dot of the first node to the left dot of the next one.'),
          t('Node ghép dữ liệu có hai chấm vào riêng. Node tách kết quả có nhiều chấm ra.', 'Nodes that merge data have two separate input dots. Nodes that split results have several output dots.'),
          t('Chuột phải vào đường nối rồi chọn Xóa kết nối.', 'Right-click a connection and choose Delete connection.'),
        ],
        note: t(
          'Hầu hết node chỉ nhận một đường vào. Node ghép nhận tối đa hai đường, mỗi chấm một đường. Bạn cũng không thể nối một node với chính nó.',
          'Most nodes accept one incoming connection. Merge nodes accept up to two, one per dot. A node cannot be connected to itself.',
        ),
      },
      {
        id: 'select',
        title: t('Chọn node', 'Select nodes'),
        lead: t('Chọn một hoặc nhiều node để di chuyển, sao chép hay xóa cùng lúc.', 'Select one or several nodes to move, copy or delete together.'),
        icon: SelectBoxIcon,
        category: 'Transform',
        media: [
          {
            kind: 'gif',
            alt: t('Kéo khung để chọn nhiều node', 'Drawing a box to select several nodes'),
            caption: t('Kéo khung chọn nhiều node', 'Box-select several nodes'),
            src: '/guide/select.gif',
          },
        ],
        steps: [
          t('Nhấp vào một node để chọn.', 'Click a node to select it.'),
          t('Kéo một khung trên vùng trống để chọn nhiều node. Khung chỉ cần chạm một phần của node.', 'Drag a box over empty space to select several nodes. The box only needs to touch part of a node.'),
          t('Giữ Ctrl (hoặc ⌘ trên Mac) rồi nhấp để thêm hoặc bớt node khỏi vùng chọn.', 'Hold Ctrl (or ⌘ on Mac) and click to add or remove a node from the selection.'),
          t('Kéo một node trong nhóm đã chọn để di chuyển cả nhóm.', 'Drag one node in a selected group to move the whole group.'),
        ],
        shortcuts: ['deselect'],
        note: t('Thanh gợi ý ở cuối canvas cho biết bạn đang chọn mấy node và có nút Bỏ chọn.', 'The hint bar at the bottom of the canvas shows how many nodes are selected and has a Deselect button.'),
      },
      {
        id: 'navigate',
        title: t('Di chuyển và phóng to', 'Move around and zoom'),
        lead: t('Xem toàn cảnh hoặc đến thẳng node bạn cần.', 'See the whole picture or jump straight to the node you need.'),
        icon: ZoomIcon,
        category: 'IO',
        media: [
          {
            kind: 'gif',
            alt: t('Phóng to, thu nhỏ và dời vùng nhìn', 'Zooming and panning the canvas'),
            caption: t('Thu phóng và dời vùng nhìn', 'Zoom and pan'),
            src: '/guide/navigate-zoom.gif',
          },
          {
            kind: 'gif',
            alt: t('Tự căn chỉnh các node', 'Auto layout of nodes'),
            caption: t('Tự căn chỉnh', 'Auto layout'),
            src: '/guide/navigate-layout.gif',
          },
        ],
        steps: [
          t('Cuộn chuột để phóng to hoặc thu nhỏ.', 'Scroll to zoom in or out.'),
          t('Giữ Space rồi kéo để dời vùng nhìn.', 'Hold Space and drag to move the view.'),
          t('Dùng bản đồ thu nhỏ ở góc để nhảy sang khu vực khác của pipeline.', 'Use the minimap in the corner to jump to another part of the pipeline.'),
          t('Bấm Tự căn chỉnh ở góc trên bên phải để xếp các node từ trái sang phải. Bạn có thể hoàn tác.', 'Press Auto layout in the top right corner to arrange nodes left to right. You can undo it.'),
        ],
        shortcuts: ['fit', 'zoomSelected'],
        keys: [{ label: t('Dời vùng nhìn', 'Pan the canvas'), combos: ['Space'] }],
        mobile: t('Kéo bằng một ngón tay để dời vùng nhìn.', 'Drag with one finger to move the view.'),
      },
      {
        id: 'edit',
        title: t('Chỉnh sửa node', 'Edit nodes'),
        lead: t('Đổi tên, sao chép, xóa và lùi lại khi lỡ tay.', 'Rename, copy, delete and step back when you slip.'),
        icon: PencilIcon,
        category: 'Custom',
        media: [
          {
            kind: 'gif',
            alt: t('Đổi tên một node', 'Renaming a node'),
            caption: t('Đổi tên', 'Rename'),
            src: '/guide/edit-rename.gif',
          },
          {
            kind: 'gif',
            alt: t('Sao chép và dán nhóm node', 'Copying and pasting a group of nodes'),
            caption: t('Sao chép và dán', 'Copy and paste'),
            src: '/guide/edit-copy-paste.gif',
          },
        ],
        steps: [
          t('Đổi tên: nhấp đúp vào tên node, hoặc chọn node rồi nhấn F2.', 'Rename: double-click the node name, or select a node and press F2.'),
          t('Sao chép, dán hoặc nhân bản các node đã chọn. Các đường nối giữa chúng đi theo.', 'Copy, paste or duplicate the selected nodes. Connections between them come along.'),
          t('Xóa: nhấn Del, hoặc chuột phải vào node rồi chọn Xóa node. Đường nối của node đó cũng bị xóa.', 'Delete: press Del, or right-click a node and choose Delete node. Its connections are removed too.'),
          t('Hoàn tác và làm lại được nhiều bước liên tiếp.', 'Undo and redo work across many steps.'),
        ],
        shortcuts: ['rename', 'copy', 'paste', 'duplicate', 'remove', 'undo', 'redo'],
        note: t('Chuột phải vào node hoặc đường nối để mở menu nhanh.', 'Right-click a node or a connection to open a quick menu.'),
      },
      {
        id: 'inspector',
        title: t('Thiết lập node', 'Set up a node'),
        lead: t('Mỗi node có một bảng thiết lập riêng.', 'Every node has its own settings panel.'),
        icon: PanelIcon,
        category: 'Merge',
        media: [
          {
            kind: 'gif',
            alt: t('Mở bảng thiết lập bằng hai lần nhấp', 'Opening the settings panel with two clicks'),
            caption: t('Nhấp hai lần để mở thiết lập', 'Click twice to open settings'),
            src: '/guide/inspector.gif',
          },
        ],
        steps: [
          t('Nhấp vào node để chọn, nhấp lần nữa để mở bảng thiết lập. Khi bảng đang mở, nhấp sang node khác là đổi ngay.', 'Click a node to select it, click again to open its settings. While the panel is open, clicking another node switches to it.'),
          t('Điền các mục cần thiết trước. Mục không bắt buộc nằm ở phần Tùy chọn thêm.', 'Fill in the required fields first. Optional ones are under More options.'),
          t('Cột được chọn từ danh sách khi node phía trước đã được nối và thiết lập.', 'Columns are picked from a list once the previous node is connected and set up.'),
          t('Nhấn Esc hoặc dấu X để đóng bảng.', 'Press Esc or the X button to close the panel.'),
          t('Dấu ! vàng trên node nghĩa là còn thiếu thiết lập. Rê chuột lên node để xem thiếu gì.', 'A yellow ! on a node means settings are missing. Hover the node to see what.'),
        ],
        mobile: t('Bảng thiết lập hiện dưới dạng một tấm trên màn hình.', 'The settings panel appears as a sheet on the screen.'),
      },
      {
        id: 'run',
        title: t('Kiểm tra lỗi và chạy', 'Check for problems and run'),
        lead: t('Sửa hết lỗi rồi chạy pipeline và xem tiến độ trực tiếp.', 'Fix problems, then run the pipeline and watch live progress.'),
        icon: PlayIcon,
        category: 'Transform',
        media: [
          {
            kind: 'gif',
            alt: t('Nhấp vào một lỗi để nhảy tới node tương ứng', 'Clicking an error to jump to its node'),
            caption: t('Từ thông báo lỗi tới đúng node', 'From an error to its node'),
            src: '/guide/run-errors.gif',
          },
          {
            kind: 'gif',
            alt: t('Theo dõi các node khi pipeline đang chạy', 'Watching nodes while the pipeline runs'),
            caption: t('Theo dõi khi chạy', 'Following a run'),
            src: '/guide/run-progress.gif',
          },
        ],
        steps: [
          t('Dấu ! đỏ trên node nghĩa là có lỗi. Mở tab Lỗi để xem chi tiết.', 'A red ! on a node means it has an error. Open the Errors tab for details.'),
          t('Nhấp vào mục lỗi để chọn và đưa node đó vào vùng nhìn. Nhấp node thêm lần nữa để mở thiết lập. Rê chuột lên mục lỗi thì node tương ứng sáng lên.', 'Click an error to select and center its node. Then click the node again to open its settings. Hovering an item highlights the node.'),
          t('Bấm Chạy. Nếu còn lỗi, tab Lỗi mở ra thay vì chạy.', 'Press Run. If problems remain, the Errors tab opens instead of running.'),
          t('Theo dõi ở tab Chạy. Node đang chạy có biểu tượng xoay, node thất bại có dấu ✕.', 'Follow it in the Run tab. A running node shows a spinner, a failed node shows ✕.'),
        ],
        shortcuts: ['run'],
        note: t('Công thức viết dở sẽ chặn việc chạy. Ứng dụng đưa bạn tới node đó để hoàn tất.', 'An unfinished formula blocks the run. The app takes you to that node so you can finish it.'),
      },
      {
        id: 'preview',
        title: t('Xem trước dữ liệu', 'Preview data'),
        lead: t('Kiểm tra dữ liệu đầu vào trước khi chạy.', 'Check your input data before running.'),
        icon: TableIcon,
        category: 'IO',
        media: [
          {
            kind: 'gif',
            alt: t('Xem trước dataset từ menu chuột phải', 'Previewing a dataset from the right-click menu'),
            caption: t('Xem trước từ canvas', 'Preview from the canvas'),
            src: '/guide/preview.gif',
          },
        ],
        steps: [
          t('Mở tab Tài nguyên ở thanh bên trái để xem các tệp dữ liệu của bạn.', 'Open the Resources tab in the left sidebar to see your data files.'),
          t('Chọn một tài nguyên để xem trước dữ liệu ở bảng bên dưới.', 'Pick a resource to preview its data in the bottom panel.'),
          t('Hoặc chuột phải vào node lấy dữ liệu và chọn Xem trước dataset.', 'Or right-click a data node and choose Preview dataset.'),
        ],
      },
      {
        id: 'collab',
        title: t('Làm việc nhóm và chỉ xem', 'Teamwork and view-only'),
        lead: t('Nhiều người có thể cùng chỉnh một pipeline.', 'Several people can edit one pipeline together.'),
        icon: ShareIcon,
        category: 'Merge',
        media: [
          {
            kind: 'gif',
            alt: t('Node bị khóa khi người khác đang chọn', 'A node locked while someone else has it selected'),
            caption: t('Node bị khóa bởi người khác', 'A node locked by a teammate'),
            src: '/guide/collab.gif',
          },
        ],
        steps: [
          t('Ảnh đại diện của những người khác trong workspace hiện ở thanh trên.', 'Avatars of other people in the workspace show in the top bar.'),
          t('Node hoặc đường nối mà người khác đang chọn bị khóa: có viền màu kèm tên họ. Bạn xem được nhưng chưa sửa được cho tới khi họ bỏ chọn.', 'A node or connection someone else has selected is locked: it gets a colored outline and their name. You can see it but not edit it until they let go.'),
          t('Thay đổi của họ tự cập nhật trên canvas của bạn.', 'Their changes appear on your canvas automatically.'),
          t('Chủ workspace bấm Chia sẻ để mời thêm người.', 'The workspace owner presses Share to invite people.'),
          t('Tài khoản Chỉ xem xem, chọn và sao chép được nhưng không sửa được.', 'View-only accounts can look, select and copy, but not edit.'),
        ],
        note: t('Khi mất kết nối, thanh trên hiện “Đang kết nối lại…”.', 'When the connection drops, the top bar shows “Reconnecting…”.'),
      },
      {
        id: 'mobile',
        title: t('Dùng trên điện thoại', 'Use it on a phone'),
        lead: t('Cách làm khác nhau đôi chút trên màn hình cảm ứng.', 'A few things work differently on a touch screen.'),
        icon: HandIcon,
        category: 'Custom',
        media: [
          {
            kind: 'gif',
            alt: t('Thêm node và dời canvas trên điện thoại', 'Adding a node and panning the canvas on a phone'),
            caption: t('Thao tác cơ bản trên điện thoại', 'Basic gestures on a phone'),
            src: '/guide/mobile.gif',
          },
        ],
        steps: [
          t('Chạm vào node trong thư viện để thêm lên canvas.', 'Tap a node in the library to add it to the canvas.'),
          t('Kéo bằng một ngón tay để dời vùng nhìn.', 'Drag with one finger to move the view.'),
          t('Bảng thiết lập hiện dạng tấm. Đóng bằng dấu X.', 'The settings panel appears as a sheet. Close it with the X button.'),
          t('Hộp Phím tắt chỉ có trên máy tính.', 'The Shortcuts dialog is only available on desktop.'),
        ],
      },
    ],
    shortcutsSection: {
      id: 'shortcuts',
      title: t('Phím tắt và chuột', 'Shortcuts and mouse'),
      lead: t('Bảng tra nhanh. Trong ứng dụng, mở hộp Phím tắt từ menu trợ giúp.', 'A quick reference. In the app, open the Shortcuts dialog from the help menu.'),
      icon: KeyboardIcon,
      category: 'IO',
    },
    faqSection: {
      id: 'troubleshooting',
      title: t('Gặp sự cố?', 'Something not working?'),
      lead: t('Những tình huống hay gặp nhất.', 'The most common situations.'),
      icon: HelpIcon,
      category: 'Custom',
      items: [
        {
          question: t('Tôi không nối được hai node.', 'I cannot connect two nodes.'),
          answer: t(
            'Node đích có thể đã có đường vào, hoặc bạn đang nối một node với chính nó. Node ghép nhận tối đa hai đường, mỗi chấm một đường.',
            'The target node may already have an incoming connection, or you are connecting a node to itself. Merge nodes accept up to two, one per dot.',
          ),
        },
        {
          question: t('Một node có tên người khác và không kéo được.', 'A node shows someone’s name and will not move.'),
          answer: t('Người đó đang chọn node này. Chờ họ bỏ chọn là bạn chỉnh được.', 'That person has the node selected. Once they deselect it, you can edit it.'),
        },
        {
          question: t('Tôi bấm Chạy nhưng pipeline không chạy.', 'I press Run but nothing runs.'),
          answer: t(
            'Mở tab Lỗi và sửa các vấn đề được liệt kê. Một công thức viết dở cũng chặn việc chạy. Tài khoản Chỉ xem không chạy được pipeline.',
            'Open the Errors tab and fix what is listed. An unfinished formula also blocks the run. View-only accounts cannot run pipelines.',
          ),
        },
        {
          question: t('Tôi lỡ xóa nhầm node.', 'I deleted a node by mistake.'),
          answer: t('Nhấn Ctrl+Z (⌘+Z trên Mac) để hoàn tác.', 'Press Ctrl+Z (⌘+Z on Mac) to undo.'),
        },
        {
          question: t('Tôi không sửa được gì cả.', 'I cannot edit anything.'),
          answer: t(
            'Bạn có thể đang dùng tài khoản Chỉ xem. Nhãn “Chỉ xem” hiện ở thanh trên. Nhờ chủ workspace đổi quyền cho bạn.',
            'You may be on a View-only account. A “View only” label shows in the top bar. Ask the workspace owner to change your access.',
          ),
        },
      ],
    },
  }
}
